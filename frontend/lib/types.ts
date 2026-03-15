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

export type ProductFeedbackCategory = "FEATURE_REQUEST" | "IMPROVEMENT" | "UI_UX_SUGGESTION" | "GENERAL";

export type ProductFeedbackStatus =
    | "NEW"
    | "UNDER_REVIEW"
    | "PLANNED"
    | "IN_PROGRESS"
    | "IMPLEMENTED"
    | "DECLINED";

export type SupportFeedbackStatus = "NEW" | "ACKNOWLEDGED" | "IN_PROGRESS" | "RESOLVED";

export interface ProductFeedback {
    id: string;
    user_name: string;
    category: ProductFeedbackCategory;
    title: string;
    description: string;
    product_area: string;
    status: ProductFeedbackStatus;
    admin_response: string;
    attachment_count: number;
    created_at: string;
    updated_at: string;
}

export interface ProductFeedbackDetail extends ProductFeedback {
    attachments: Array<{
        id: string;
        filename: string;
        url: string;
        size: number;
        content_type: string;
    }>;
}

export interface SupportFeedbackNote {
    id: string;
    author_name: string;
    content: string;
    created_at: string;
    updated_at: string;
}

export interface SupportExperienceFeedback {
    id: string;
    user_name: string;
    order_id: string | null;
    order_name: string | null;
    related_ticket_id: string | null;
    rating: number;
    went_well: string;
    could_improve: string;
    additional_comments: string;
    status: SupportFeedbackStatus;
    created_at: string;
    updated_at: string;
}

export interface SupportExperienceFeedbackDetail extends SupportExperienceFeedback {
    notes: SupportFeedbackNote[];
}

export interface FeedbackAnalytics {
    total_product_feedback: number;
    total_support_feedback: number;
    avg_support_rating: number;
    product_feedback_by_category: Record<string, number>;
    product_feedback_by_status: Record<string, number>;
    support_feedback_by_rating: Record<string, number>;
}

const ROLE_SET = new Set<UserRole>(["CUSTOMER", "L1_SUPPORT", "L2_SUPPORT", "ADMIN"]);

export function isUserRole(value: unknown): value is UserRole {
    return typeof value === "string" && ROLE_SET.has(value as UserRole);
}

export function isStaffRole(role: UserRole): boolean {
    return role === "L1_SUPPORT" || role === "L2_SUPPORT" || role === "ADMIN";
}
