export function formatOrderRef(orderId: string, length: number = 8): string {
    const normalized = orderId.replace(/-/g, "").toUpperCase();
    const ref = normalized.slice(0, Math.max(1, length));
    return `#CML-${ref}`;
}
