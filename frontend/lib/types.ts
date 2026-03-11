export type UserRole = "CUSTOMER" | "L1_SUPPORT" | "L2_SUPPORT" | "ADMIN";

export interface AuthUser {
    id: string;
    email: string;
    role: UserRole;
    first_name: string;
    last_name: string;
    phone: string;
    timezone?: string;
    notification_order_updates?: boolean;
    notification_product_updates?: boolean;
    notification_security_alerts?: boolean;
    email_verified: boolean;
}

const ROLE_SET = new Set<UserRole>(["CUSTOMER", "L1_SUPPORT", "L2_SUPPORT", "ADMIN"]);

export function isUserRole(value: unknown): value is UserRole {
    return typeof value === "string" && ROLE_SET.has(value as UserRole);
}

export function isStaffRole(role: UserRole): boolean {
    return role === "L1_SUPPORT" || role === "L2_SUPPORT" || role === "ADMIN";
}
