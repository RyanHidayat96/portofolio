import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const defaultInputPath = path.join(projectRoot, "public", "models", "portfolio-3d", "haker_room.glb");
const inputPath = process.argv[2] ? path.resolve(process.argv[2]) : defaultInputPath;
const outputPath = process.argv[3] ? path.resolve(process.argv[3]) : inputPath;
const maxTextureDimension = 1024;
const jpegQuality = 82;

function align4(length) {
  return (length + 3) & ~3;
}

function padBuffer4(buffer, padByte = 0x00) {
  const paddedLength = align4(buffer.length);
  if (paddedLength === buffer.length) return buffer;
  const padded = Buffer.alloc(paddedLength, padByte);
  buffer.copy(padded);
  return padded;
}

function parseGlb(buffer) {
  const magic = buffer.readUInt32LE(0);
  const version = buffer.readUInt32LE(4);
  if (magic !== 0x46546c67 || version !== 2) {
    throw new Error("Unsupported GLB container (expected glTF 2.0 binary).");
  }

  const jsonLength = buffer.readUInt32LE(12);
  const jsonType = buffer.readUInt32LE(16);
  if (jsonType !== 0x4e4f534a) {
    throw new Error("Expected JSON chunk at offset 12.");
  }

  const jsonStart = 20;
  const jsonEnd = jsonStart + jsonLength;
  const json = JSON.parse(buffer.subarray(jsonStart, jsonEnd).toString("utf8"));

  const binLength = buffer.readUInt32LE(jsonEnd);
  const binType = buffer.readUInt32LE(jsonEnd + 4);
  if (binType !== 0x004e4942) {
    throw new Error("Expected BIN chunk immediately after JSON chunk.");
  }

  const binStart = jsonEnd + 8;
  const bin = buffer.subarray(binStart, binStart + binLength);
  return { json, bin };
}

function buildGlb(json, binChunks) {
  const rawBin = Buffer.concat(binChunks);
  const paddedBin = padBuffer4(rawBin, 0x00);

  json.buffers = [{ ...(json.buffers?.[0] ?? {}), byteLength: paddedBin.length }];

  const rawJson = Buffer.from(JSON.stringify(json), "utf8");
  const paddedJson = padBuffer4(rawJson, 0x20);

  const totalLength = 12 + 8 + paddedJson.length + 8 + paddedBin.length;
  const out = Buffer.alloc(totalLength);

  out.writeUInt32LE(0x46546c67, 0);
  out.writeUInt32LE(2, 4);
  out.writeUInt32LE(totalLength, 8);

  out.writeUInt32LE(paddedJson.length, 12);
  out.writeUInt32LE(0x4e4f534a, 16);
  paddedJson.copy(out, 20);

  const binHeaderOffset = 20 + paddedJson.length;
  out.writeUInt32LE(paddedBin.length, binHeaderOffset);
  out.writeUInt32LE(0x004e4942, binHeaderOffset + 4);
  paddedBin.copy(out, binHeaderOffset + 8);

  return out;
}

async function compressImageBuffer(slice, fallbackMimeType) {
  const image = sharp(slice);
  const metadata = await image.metadata();
  let usesAlpha = false;

  if (metadata.hasAlpha) {
    const stats = await sharp(slice).stats();
    const alphaChannel = stats.channels[3];
    usesAlpha = Boolean(alphaChannel && alphaChannel.min < 255);
  }

  const resized = sharp(slice).resize({
    width: maxTextureDimension,
    height: maxTextureDimension,
    fit: "inside",
    withoutEnlargement: true
  });

  if (usesAlpha) {
    const data = await resized
      .png({ compressionLevel: 9, palette: true, quality: jpegQuality })
      .toBuffer();
    return { data, mimeType: "image/png" };
  }

  const data = await resized
    .jpeg({ quality: jpegQuality, mozjpeg: true })
    .toBuffer();
  return { data, mimeType: data.length <= slice.length || fallbackMimeType === "image/png" ? "image/jpeg" : fallbackMimeType };
}

async function optimizeGlbTextures() {
  const sourceBuffer = await fs.readFile(inputPath);
  const { json, bin } = parseGlb(sourceBuffer);

  const sourceImages = json.images ?? [];
  const sourceBufferViews = json.bufferViews ?? [];
  const imageBufferViewSet = new Set(
    sourceImages.map((image) => image.bufferView).filter((index) => index !== undefined)
  );

  // Verify no accessor shares an image bufferView before stripping image payloads.
  for (const accessor of json.accessors ?? []) {
    if (accessor.bufferView !== undefined && imageBufferViewSet.has(accessor.bufferView)) {
      throw new Error(`Accessor shares bufferView ${accessor.bufferView} with an image.`);
    }
  }

  const newBufferViews = [];
  const binChunks = [];
  let binByteOffset = 0;

  const appendBinSlice = (slice, templateView) => {
    const padded = padBuffer4(slice, 0x00);
    const bufferView = {
      ...templateView,
      buffer: 0,
      byteOffset: binByteOffset,
      byteLength: slice.length
    };
    const viewIndex = newBufferViews.length;
    newBufferViews.push(bufferView);
    binChunks.push(padded);
    binByteOffset += padded.length;
    return viewIndex;
  };

  // Preserve every non-image bufferView intact and remap accessors to new indices.
  const bufferViewRemap = new Map();
  sourceBufferViews.forEach((bv, oldIndex) => {
    if (imageBufferViewSet.has(oldIndex)) return;
    const offset = bv.byteOffset ?? 0;
    const slice = bin.subarray(offset, offset + bv.byteLength);
    const newIndex = appendBinSlice(slice, bv);
    bufferViewRemap.set(oldIndex, newIndex);
  });

  const remapBufferViewRef = (obj) => {
    if (obj && obj.bufferView !== undefined) {
      const mapped = bufferViewRemap.get(obj.bufferView);
      if (mapped === undefined) {
        throw new Error(`Missing remapped bufferView for index ${obj.bufferView}.`);
      }
      obj.bufferView = mapped;
    }
  };

  for (const accessor of json.accessors ?? []) {
    remapBufferViewRef(accessor);
    remapBufferViewRef(accessor.sparse?.indices);
    remapBufferViewRef(accessor.sparse?.values);
  }

  // Deduplicate and compress image payloads.
  const compressedByHash = new Map();
  const imageIndexRemap = new Map();
  const uniqueImages = [];

  for (let i = 0; i < sourceImages.length; i += 1) {
    const image = sourceImages[i];
    if (image.bufferView === undefined) {
      imageIndexRemap.set(i, uniqueImages.length);
      uniqueImages.push(image);
      continue;
    }

    const bv = sourceBufferViews[image.bufferView];
    const offset = bv.byteOffset ?? 0;
    const slice = bin.subarray(offset, offset + bv.byteLength);
    const hash = crypto.createHash("sha256").update(slice).digest("hex");

    let entry = compressedByHash.get(hash);
    if (!entry) {
      const compressed = await compressImageBuffer(slice, image.mimeType ?? "image/png");
      const finalData = compressed.data.length < slice.length ? compressed.data : slice;
      const finalMimeType = compressed.data.length < slice.length ? compressed.mimeType : (image.mimeType ?? compressed.mimeType);
      const bufferViewIndex = appendBinSlice(finalData, { buffer: 0 });
      const newImageIndex = uniqueImages.length;
      uniqueImages.push({
        ...(image.name ? { name: image.name } : {}),
        bufferView: bufferViewIndex,
        mimeType: finalMimeType
      });
      entry = { newImageIndex };
      compressedByHash.set(hash, entry);
    }

    imageIndexRemap.set(i, entry.newImageIndex);
  }

  for (const texture of json.textures ?? []) {
    if (texture.source !== undefined && imageIndexRemap.has(texture.source)) {
      texture.source = imageIndexRemap.get(texture.source);
    }
  }

  json.images = uniqueImages;
  json.bufferViews = newBufferViews;

  const outputBuffer = buildGlb(json, binChunks);
  await fs.writeFile(outputPath, outputBuffer);

  console.log(
    `Optimized textures: ${sourceImages.length} -> ${uniqueImages.length} unique images; ` +
      `${(sourceBuffer.length / 1024 / 1024).toFixed(2)} MB -> ${(outputBuffer.length / 1024 / 1024).toFixed(2)} MB`
  );
}

await optimizeGlbTextures();
