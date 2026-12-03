import { prisma } from "./prisma";
import { AppError } from "./errors";

// We answer 404 (not 403) so we do not reveal that someone else's resource exists
export async function requireOwnedShop(shopId: string, ownerId: string) {
  const shop = await prisma.shop.findFirst({ where: { id: shopId, ownerId } });
  if (!shop) throw new AppError(404, "SHOP_NOT_FOUND", "Shop not found");
  return shop;
}

export async function requireOwnedService(id: string, ownerId: string) {
  const service = await prisma.service.findFirst({ where: { id, shop: { ownerId } } });
  if (!service) throw new AppError(404, "SERVICE_NOT_FOUND", "Service not found");
  return service;
}

export async function requireOwnedStaff(id: string, ownerId: string) {
  const staff = await prisma.staff.findFirst({ where: { id, shop: { ownerId } } });
  if (!staff) throw new AppError(404, "STAFF_NOT_FOUND", "Staff not found");
  return staff;
}

export function isUniqueError(e: unknown) {
  return typeof e === "object" && e !== null && (e as { code?: string }).code === "P2002";
}
