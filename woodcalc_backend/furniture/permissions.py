from rest_framework.permissions import SAFE_METHODS, BasePermission

from crm.locking import ensure_room_unlocked


class DesignRoomNotLocked(BasePermission):
    def has_object_permission(self, request, view, obj):
        if request.method in SAFE_METHODS:
            return True
        design = obj if hasattr(obj, 'room') else obj.design
        ensure_room_unlocked(design.room)
        return True
