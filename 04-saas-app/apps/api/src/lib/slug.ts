import { randomBytes } from "crypto";
import { prisma } from "./prisma";

export function slugify(input: string) {
  return input
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
}

// Non-Latin names (e.g. Khmer) slugify to "", so we fall back to "shop"
export async function uniqueSlug(name: string) {
  const base = slugify(name) || "shop";
  for (let i = 0; i < 5; i++) {
    const candidate = i === 0 ? base : `${base}-${randomBytes(2).toString("hex")}`;
    const taken = await prisma.shop.findUnique({ where: { slug: candidate } });
    if (!taken) return candidate;
  }
  return `${base}-${randomBytes(4).toString("hex")}`;
}
