/** Read the product photo and scale it down (keeping its shape) so frames draw quickly and stay sharp. */
export async function preparePhoto(file: File, maxSide = 1600): Promise<string> {
  if (!file.type.startsWith("image/")) throw new Error("Choose an image file (JPG, PNG or WebP).");
  if (file.size > 15 * 1024 * 1024) throw new Error("The photo is larger than 15 MB. Choose a smaller one.");
  const bitmap = await createImageBitmap(file);
  if (Math.min(bitmap.width, bitmap.height) < 300) {
    bitmap.close();
    throw new Error("The photo is too small. Use one at least 300 pixels on each side.");
  }
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return canvas.toDataURL("image/jpeg", 0.92);
}

/** File name for the download, from the product name. */
export const fileName = (productName: string) =>
  `${productName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "product"}-ad.mp4`;
