import { cn } from "@/lib/utils";

type AvatarSize = "xs" | "sm" | "md" | "lg" | "xl";

interface GeneratedAvatarProps {
    seed: string;
    size?: AvatarSize;
    className?: string;
}

const SIZE_CONFIG: Record<AvatarSize, { container: string; img: string }> = {
    xs: { container: "w-6 h-6", img: "w-5 h-5" },
    sm: { container: "w-8 h-8", img: "w-7 h-7" },
    md: { container: "w-10 h-10", img: "w-9 h-9" },
    lg: { container: "w-12 h-12", img: "w-11 h-11" },
    xl: { container: "w-16 h-16", img: "w-14 h-14" },
};

export function GeneratedAvatar({ seed, size = "md", className }: GeneratedAvatarProps) {
    const encodedSeed = encodeURIComponent(seed);
    
    return (
        <div
            className={cn(
                "relative rounded-full overflow-hidden bg-slate-700 flex items-center justify-center flex-shrink-0",
                SIZE_CONFIG[size].container,
                className
            )}
        >
            <img
                src={`https://api.dicebear.com/7.x/initials/svg?seed=${encodedSeed}&backgroundColor=1e293b&textColor=ffffff`}
                alt={`Avatar for ${seed}`}
                className={cn("rounded-full", SIZE_CONFIG[size].img)}
            />
        </div>
    );
}

interface RoleAvatarProps {
    role: "ADMIN" | "L1_SUPPORT" | "L2_SUPPORT" | "L3_SUPPORT" | "CUSTOMER" | "ENGINEER";
    seed: string;
    size?: AvatarSize;
    className?: string;
}

const ROLE_AVATAR_STYLES: Record<string, string> = {
    ADMIN: "border-2 border-purple-500",
    L1_SUPPORT: "border-2 border-blue-500",
    L2_SUPPORT: "border-2 border-cyan-500",
    L3_SUPPORT: "border-2 border-orange-500",
    CUSTOMER: "border-2 border-green-500",
    ENGINEER: "border-2 border-emerald-500",
};

export function RoleAvatar({ role, seed, size = "md", className }: RoleAvatarProps) {
    return (
        <div className={cn("relative rounded-full", ROLE_AVATAR_STYLES[role] || "", className)}>
            <GeneratedAvatar seed={seed} size={size} />
        </div>
    );
}

interface InitialsAvatarProps {
    name: string;
    email: string;
    size?: AvatarSize;
    className?: string;
}

const AVATAR_COLORS = [
    "bg-blue-600", "bg-violet-600", "bg-emerald-600", "bg-rose-600",
    "bg-amber-600", "bg-cyan-600", "bg-indigo-600", "bg-teal-600",
    "bg-purple-600", "bg-pink-600", "bg-orange-600", "bg-red-600",
];

function getAvatarColor(id: string): string {
    let hash = 0;
    for (let i = 0; i < id.length; i++) {
        hash = (hash * 31 + id.charCodeAt(i)) & 0xffff;
    }
    return AVATAR_COLORS[hash % AVATAR_COLORS.length];
}

function getInitials(name: string, email: string): string {
    if (name.trim()) {
        const parts = name.trim().split(" ");
        return parts.length >= 2
            ? (parts[0][0] + parts[parts.length - 1][0]).toUpperCase()
            : parts[0].slice(0, 2).toUpperCase();
    }
    return email.slice(0, 2).toUpperCase();
}

export function InitialsAvatar({ name, email, size = "md", className, id }: InitialsAvatarProps & { id?: string }) {
    const initials = getInitials(name, email);
    const color = id ? getAvatarColor(id) : "bg-slate-600";
    
    return (
        <div
            className={cn(
                "rounded-full flex items-center justify-center flex-shrink-0 font-bold text-white",
                SIZE_CONFIG[size].container,
                color,
                className
            )}
        >
            <span className={cn(SIZE_CONFIG[size].img.split(" ").map(c => c.replace("w-", "text-").replace("h-", "")))}>
                {initials}
            </span>
        </div>
    );
}
