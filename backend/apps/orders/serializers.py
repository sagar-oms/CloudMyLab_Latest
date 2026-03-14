from __future__ import annotations

from rest_framework import serializers

from apps.orders.access import resolve_order_item_access, resolve_order_item_access_details
from apps.orders.models import Order, OrderExtension, OrderItem, OrderState, OrderStateHistory
from apps.qa.services import get_qa_progress


class OrderItemCreateSerializer(serializers.Serializer):
    product_id = serializers.UUIDField()
    start_time = serializers.DateTimeField()
    duration_days = serializers.IntegerField(min_value=1, required=False, allow_null=True)


class OrderCreateSerializer(serializers.Serializer):
    items = serializers.ListSerializer(child=OrderItemCreateSerializer(), allow_empty=False)


class OrderExtendSerializer(serializers.Serializer):
    extension_days = serializers.IntegerField(min_value=1)
    success_url = serializers.URLField()
    cancel_url = serializers.URLField()


class OrderListQuerySerializer(serializers.Serializer):
    search = serializers.CharField(required=False, allow_blank=True)
    state = serializers.CharField(required=False, allow_blank=True)
    date_from = serializers.DateField(required=False)
    date_to = serializers.DateField(required=False)
    page = serializers.IntegerField(required=False, min_value=1)
    per_page = serializers.IntegerField(required=False, min_value=1)

    def validate(self, attrs):
        date_from = attrs.get("date_from")
        date_to = attrs.get("date_to")
        if date_from and date_to and date_from > date_to:
            raise serializers.ValidationError("date_from must be earlier than or equal to date_to")
        return attrs


class OrderStateHistorySerializer(serializers.ModelSerializer):
    class Meta:
        model = OrderStateHistory
        fields = ["from_state", "to_state", "triggered_by", "notes", "created_at"]


class OrderExtensionSerializer(serializers.ModelSerializer):
    class Meta:
        model = OrderExtension
        fields = ["id", "extension_days", "cost_usd", "paid_at", "created_at"]


def _order_items(obj: Order) -> list[OrderItem]:
    return list(obj.items.all())


def _paid_extensions(obj: Order) -> list[OrderExtension]:
    return sorted((ext for ext in obj.extensions.all() if ext.paid_at), key=lambda ext: ext.paid_at or ext.created_at)


def _max_extension_days(obj: Order) -> int:
    items = _order_items(obj)
    if not items:
        return 0
    return min(item.product.default_duration_days for item in items)


def _remaining_extension_days(obj: Order) -> int:
    cap = _max_extension_days(obj)
    consumed = sum(ext.extension_days for ext in _paid_extensions(obj))
    return max(0, int(cap) - int(consumed))


def _state_transition_time(obj: Order, to_state: str):
    for entry in obj.state_history.all():
        if entry.to_state == to_state:
            return entry.created_at
    return None


class OrderItemSerializer(serializers.ModelSerializer):
    product_id = serializers.UUIDField(source="product.id", read_only=True)
    product_name = serializers.CharField(source="product.name", read_only=True)
    product_type = serializers.CharField(source="product.product_type", read_only=True)
    lab_name = serializers.CharField(source="product.lab_name", read_only=True)
    lab_access_url = serializers.SerializerMethodField()
    lab_credentials = serializers.SerializerMethodField()
    access_details = serializers.SerializerMethodField()

    def _can_expose_access(self, obj: OrderItem) -> bool:
        # Customer-facing serializers should not expose access data until the order is delivered.
        restrict_customer_access = bool(self.context.get("restrict_customer_access", False))
        if not restrict_customer_access:
            return True
        return obj.order.state in {OrderState.ACTIVE, OrderState.EXTENDED}

    def get_lab_access_url(self, obj: OrderItem):
        if not self._can_expose_access(obj):
            return ""
        url, _credentials = resolve_order_item_access(
            obj,
            include_env_fallback=False,
        )
        return url

    def get_lab_credentials(self, obj: OrderItem):
        if not self._can_expose_access(obj):
            return {}
        _url, credentials = resolve_order_item_access(
            obj,
            include_env_fallback=False,
        )
        return credentials

    def get_access_details(self, obj: OrderItem):
        if not self._can_expose_access(obj):
            return {}
        return resolve_order_item_access_details(
            obj,
            include_env_fallback=False,
        )

    class Meta:
        model = OrderItem
        fields = [
            "id",
            "product_id",
            "product_name",
            "product_type",
            "lab_name",
            "start_time",
            "end_time",
            "duration_days",
            "provision_trigger_time",
            "unit_price_usd",
            "state",
            "lab_access_url",
            "lab_credentials",
            "access_details",
        ]


class OrderListSerializer(serializers.ModelSerializer):
    primary_product_id = serializers.SerializerMethodField()
    primary_product_name = serializers.SerializerMethodField()
    start_time = serializers.SerializerMethodField()
    lab_start_time = serializers.SerializerMethodField()
    lab_end_time = serializers.SerializerMethodField()
    duration_days = serializers.SerializerMethodField()
    provisioning_scheduled_at = serializers.SerializerMethodField()
    provisioning_started_at = serializers.SerializerMethodField()
    last_extended_at = serializers.SerializerMethodField()
    total_extended_days = serializers.SerializerMethodField()
    max_extension_days = serializers.SerializerMethodField()
    remaining_extension_days = serializers.SerializerMethodField()

    class Meta:
        model = Order
        fields = [
            "id",
            "state",
            "total_amount_usd",
            "created_at",
            "updated_at",
            "primary_product_id",
            "primary_product_name",
            "start_time",
            "lab_start_time",
            "lab_end_time",
            "duration_days",
            "provisioning_scheduled_at",
            "provisioning_started_at",
            "last_extended_at",
            "total_extended_days",
            "max_extension_days",
            "remaining_extension_days",
        ]

    @staticmethod
    def _primary_item(obj: Order):
        items = _order_items(obj)
        if not items:
            return None
        return min(items, key=lambda item: item.start_time)

    def get_primary_product_id(self, obj):
        item = self._primary_item(obj)
        if not item:
            return None
        return item.product_id

    def get_primary_product_name(self, obj):
        item = self._primary_item(obj)
        if not item:
            return None
        return item.product.name

    def get_start_time(self, obj):
        item = self._primary_item(obj)
        if not item:
            return None
        return item.start_time

    def get_lab_start_time(self, obj):
        item = self._primary_item(obj)
        if not item:
            return None
        return item.start_time

    def get_lab_end_time(self, obj):
        items = _order_items(obj)
        if not items:
            return None
        return max(items, key=lambda item: item.end_time).end_time

    def get_duration_days(self, obj):
        item = self._primary_item(obj)
        if not item:
            return None
        return item.duration_days

    def get_provisioning_scheduled_at(self, obj):
        return _state_transition_time(obj, "PROVISIONING_SCHEDULED")

    def get_provisioning_started_at(self, obj):
        return _state_transition_time(obj, "PROVISIONING")

    def get_last_extended_at(self, obj):
        extensions = _paid_extensions(obj)
        if not extensions:
            return None
        return extensions[-1].paid_at

    def get_total_extended_days(self, obj):
        return sum(ext.extension_days for ext in _paid_extensions(obj))

    def get_max_extension_days(self, obj):
        return _max_extension_days(obj)

    def get_remaining_extension_days(self, obj):
        return _remaining_extension_days(obj)


class OrderDetailSerializer(serializers.ModelSerializer):
    items = OrderItemSerializer(many=True, read_only=True)
    state_history = OrderStateHistorySerializer(many=True, read_only=True)
    extensions = OrderExtensionSerializer(many=True, read_only=True)
    qa_summary = serializers.SerializerMethodField()
    lab_start_time = serializers.SerializerMethodField()
    lab_end_time = serializers.SerializerMethodField()
    provisioning_scheduled_at = serializers.SerializerMethodField()
    provisioning_started_at = serializers.SerializerMethodField()
    last_extended_at = serializers.SerializerMethodField()
    total_extended_days = serializers.SerializerMethodField()
    max_extension_days = serializers.SerializerMethodField()
    remaining_extension_days = serializers.SerializerMethodField()
    invoice = serializers.SerializerMethodField()
    lab_credentials = serializers.SerializerMethodField()

    class Meta:
        model = Order
        fields = [
            "id",
            "state",
            "total_amount_usd",
            "stripe_payment_intent_id",
            "created_at",
            "updated_at",
            "lab_start_time",
            "lab_end_time",
            "provisioning_scheduled_at",
            "provisioning_started_at",
            "last_extended_at",
            "total_extended_days",
            "max_extension_days",
            "remaining_extension_days",
            "items",
            "extensions",
            "state_history",
            "qa_summary",
            "invoice",
            "lab_credentials",
        ]

    @staticmethod
    def get_lab_credentials(obj):
        """Fetch latest credentials from centralized store."""
        try:
            from apps.accounts.models import CustomerCredential
            cred = CustomerCredential.objects.filter(customer=obj.customer).first()
            if cred:
                return {
                    "eveng_username": cred.eveng_username,
                    "eveng_password": cred.eveng_password,
                    "eveng_lab_url": cred.eveng_lab_url,
                    "inuvika_username": cred.inuvika_username,
                    "inuvika_password": cred.inuvika_password,
                    "vdi_session_url": cred.vdi_session_url,
                    "jumphost_ip": cred.jumphost_ip,
                }
        except Exception:
            pass
        return None

    @staticmethod
    def get_qa_summary(obj):
        return get_qa_progress(obj)

    @staticmethod
    def get_lab_start_time(obj):
        items = _order_items(obj)
        if not items:
            return None
        return min(items, key=lambda item: item.start_time).start_time

    @staticmethod
    def get_lab_end_time(obj):
        items = _order_items(obj)
        if not items:
            return None
        return max(items, key=lambda item: item.end_time).end_time

    @staticmethod
    def get_provisioning_scheduled_at(obj):
        return _state_transition_time(obj, "PROVISIONING_SCHEDULED")

    @staticmethod
    def get_provisioning_started_at(obj):
        return _state_transition_time(obj, "PROVISIONING")

    @staticmethod
    def get_last_extended_at(obj):
        extensions = _paid_extensions(obj)
        if not extensions:
            return None
        return extensions[-1].paid_at

    @staticmethod
    def get_total_extended_days(obj):
        return sum(ext.extension_days for ext in _paid_extensions(obj))

    @staticmethod
    def get_max_extension_days(obj):
        return _max_extension_days(obj)

    @staticmethod
    def get_remaining_extension_days(obj):
        return _remaining_extension_days(obj)

    @staticmethod
    def get_invoice(obj):
        try:
            invoice = obj.invoice
            if not invoice.pdf_file:
                return None
            return {
                "invoice_number": invoice.invoice_number,
                "pdf_url": invoice.pdf_file.url,
                "issued_at": invoice.issued_at,
            }
        except Exception:
            return None
