from django.contrib import admin

from apps.orders.models import Order, OrderExtension, OrderItem, OrderStateHistory


class OrderItemInline(admin.TabularInline):
    model = OrderItem
    extra = 0
    readonly_fields = ("openstack_project", "vm_id", "vm_ip", "network_id", "router_id")
    
    def openstack_project(self, obj):
        creds = obj.lab_credentials or {}
        return creds.get("OPENSTACK_PROJECT_NAME", "-")
    openstack_project.short_description = "OpenStack Project"

@admin.register(Order)
class OrderAdmin(admin.ModelAdmin):
    list_display = ("id", "customer", "state", "total_amount_usd", "created_at")
    list_filter = ("state",)
    search_fields = ("id", "customer__email")
    inlines = [OrderItemInline]


@admin.register(OrderStateHistory)
class OrderStateHistoryAdmin(admin.ModelAdmin):
    list_display = ("order", "from_state", "to_state", "triggered_by", "created_at")
    list_filter = ("to_state", "triggered_by")


@admin.register(OrderExtension)
class OrderExtensionAdmin(admin.ModelAdmin):
    list_display = ("order", "extension_days", "cost_usd", "created_at")
