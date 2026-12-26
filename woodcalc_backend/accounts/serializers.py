from rest_framework import serializers
from rest_framework_simplejwt.serializers import TokenObtainPairSerializer
from django.contrib.auth import get_user_model
from tenants.models import FIELD_ROLES, enabled_features
from tenants.permissions import can_manage_field_ops, can_see_costs
from .models import ArchitectProfile, ManufacturerProfile, SupplierProfile, EmailAccount

User = get_user_model()


class CustomerRegisterSerializer(serializers.ModelSerializer):
    password = serializers.CharField(write_only=True, min_length=8)

    class Meta:
        model = User
        fields = ['id', 'first_name', 'last_name', 'email', 'password', 'phone', 'city']

    def create(self, validated_data):
        password = validated_data.pop('password')
        user = User(**validated_data)
        user.username = validated_data['email']
        user.user_type = 'customer'
        user.set_password(password)
        user.save()
        return user


class ArchitectRegisterSerializer(serializers.ModelSerializer):
    password = serializers.CharField(write_only=True, min_length=8)
    company_studio_name = serializers.CharField(required=False, allow_blank=True)
    license_number = serializers.CharField(required=False, allow_blank=True)
    portfolio_url = serializers.URLField(required=False, allow_blank=True)
    specialization = serializers.ChoiceField(
        choices=['residential', 'commercial', 'both'], default='both'
    )
    years_of_experience = serializers.IntegerField(min_value=0, default=0)

    class Meta:
        model = User
        fields = [
            'id', 'first_name', 'last_name', 'email', 'password', 'phone', 'city',
            'company_studio_name', 'license_number', 'portfolio_url',
            'specialization', 'years_of_experience',
        ]

    def create(self, validated_data):
        profile_fields = {
            'company_studio_name': validated_data.pop('company_studio_name', ''),
            'license_number': validated_data.pop('license_number', ''),
            'portfolio_url': validated_data.pop('portfolio_url', ''),
            'specialization': validated_data.pop('specialization', 'both'),
            'years_of_experience': validated_data.pop('years_of_experience', 0),
        }
        password = validated_data.pop('password')
        user = User(**validated_data)
        user.username = validated_data['email']
        user.user_type = 'architect'
        user.set_password(password)
        user.save()
        ArchitectProfile.objects.create(user=user, **profile_fields)
        return user


class ManufacturerRegisterSerializer(serializers.ModelSerializer):
    password = serializers.CharField(write_only=True, min_length=8)
    factory_company_name = serializers.CharField()
    commercial_registration_number = serializers.CharField(required=False, allow_blank=True)
    production_capacity = serializers.CharField(required=False, allow_blank=True)
    governorate_region = serializers.CharField(required=False, allow_blank=True)

    class Meta:
        model = User
        fields = [
            'id', 'first_name', 'last_name', 'email', 'password', 'phone', 'city',
            'factory_company_name', 'commercial_registration_number',
            'production_capacity', 'governorate_region',
        ]

    def create(self, validated_data):
        profile_fields = {
            'factory_company_name': validated_data.pop('factory_company_name'),
            'commercial_registration_number': validated_data.pop('commercial_registration_number', ''),
            'production_capacity': validated_data.pop('production_capacity', ''),
            'governorate_region': validated_data.pop('governorate_region', ''),
        }
        password = validated_data.pop('password')
        user = User(**validated_data)
        user.username = validated_data['email']
        user.user_type = 'manufacturer'
        user.set_password(password)
        user.save()
        ManufacturerProfile.objects.create(user=user, **profile_fields)
        return user


class SupplierRegisterSerializer(serializers.ModelSerializer):
    password = serializers.CharField(write_only=True, min_length=8)
    company_name = serializers.CharField()
    commercial_registration_number = serializers.CharField(required=False, allow_blank=True)
    materials_supplied = serializers.ListField(
        child=serializers.CharField(), required=False, default=list
    )
    delivery_coverage_area = serializers.CharField(required=False, allow_blank=True)

    class Meta:
        model = User
        fields = [
            'id', 'first_name', 'last_name', 'email', 'password', 'phone', 'city',
            'company_name', 'commercial_registration_number',
            'materials_supplied', 'delivery_coverage_area',
        ]

    def create(self, validated_data):
        profile_fields = {
            'company_name': validated_data.pop('company_name'),
            'commercial_registration_number': validated_data.pop('commercial_registration_number', ''),
            'materials_supplied': validated_data.pop('materials_supplied', []),
            'delivery_coverage_area': validated_data.pop('delivery_coverage_area', ''),
        }
        password = validated_data.pop('password')
        user = User(**validated_data)
        user.username = validated_data['email']
        user.user_type = 'supplier'
        user.set_password(password)
        user.save()
        SupplierProfile.objects.create(user=user, **profile_fields)
        return user


class UserMeSerializer(serializers.ModelSerializer):
    company = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = ['id', 'first_name', 'last_name', 'email', 'phone', 'city', 'user_type', 'is_verified', 'is_staff', 'company', 'onboarding_progress']

    def get_company(self, obj):
        membership = getattr(obj, 'company_membership', None)
        if not membership:
            return None
        company = membership.company
        return {
            'id': str(company.id),
            'name': company.name,
            'slug': company.slug,
            'status': company.status,
            'trial_ends_at': company.trial_ends_at,
            'subscription_ends_at': company.subscription_ends_at,
            'grace_ends_at': company.grace_ends_at,
            'role': membership.role,
            'permissions': membership.permissions,
            'can_manage_field_ops': can_manage_field_ops(obj, company),
            'features': enabled_features(company),
            # Field accounts never see costs and must get no price/cost keys at
            # all (field_ops tests), so the flag is only sent to office roles;
            # the frontend reads a missing flag as false.
            **({} if membership.role in FIELD_ROLES else {'can_see_costs': can_see_costs(membership)}),
        }


class EmailAccountSerializer(serializers.ModelSerializer):
    """Handles connecting a user's email account. app_password is write-only input
    used to derive encrypted_app_password; it is never returned in API responses."""
    app_password = serializers.CharField(write_only=True)

    class Meta:
        model = EmailAccount
        fields = ['id', 'email_address', 'app_password', 'smtp_host', 'smtp_port', 'is_active', 'connected_at']
        read_only_fields = ['id', 'connected_at']

    def create(self, validated_data):
        from .email_crypto import encrypt_password
        plain_password = validated_data.pop('app_password')
        validated_data['encrypted_app_password'] = encrypt_password(plain_password)
        validated_data['user'] = self.context['request'].user
        return EmailAccount.objects.create(**validated_data)

    def update(self, instance, validated_data):
        from .email_crypto import encrypt_password
        plain_password = validated_data.pop('app_password', None)
        if plain_password:
            instance.encrypted_app_password = encrypt_password(plain_password)
        for attr, value in validated_data.items():
            setattr(instance, attr, value)
        instance.save()
        return instance


class PasswordResetRequestSerializer(serializers.Serializer):
    email = serializers.EmailField()


class PasswordResetConfirmSerializer(serializers.Serializer):
    token = serializers.CharField()
    new_password = serializers.CharField(write_only=True, min_length=8)


class EmailTokenObtainPairSerializer(TokenObtainPairSerializer):
    """Login with the email in any letter case. Emails are stored as typed at
    signup (e.g. "Omar@gmail.com"), and the stock serializer matches exactly,
    so "omar@gmail.com" used to fail as a wrong password. An exact match wins
    in case two accounts differ only by case."""

    def validate(self, attrs):
        email = (attrs.get(self.username_field) or '').strip()
        user = (User.objects.filter(email=email).first()
                or User.objects.filter(email__iexact=email).first())
        attrs[self.username_field] = user.email if user else email
        return super().validate(attrs)
