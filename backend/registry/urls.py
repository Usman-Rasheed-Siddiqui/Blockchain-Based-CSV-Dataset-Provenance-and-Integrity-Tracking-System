from django.urls import path, re_path

from . import views

urlpatterns = [
    path("health/", views.health),
    path("auth/me/", views.me),
    path("auth/google/", views.google_login),
    path("auth/logout/", views.logout),
    path("alerts/", views.alerts_list),
    path("alerts/mark-read/", views.alerts_mark_read),
    path("alerts/<int:pk>/", views.alert_delete),
    path("alerts/<int:pk>/hide/", views.alert_hide),
    path("datasets/", views.register_dataset),
    path("datasets/check/", views.check_dataset),
    path("datasets/mine/", views.my_datasets),
    re_path(r"^datasets/(?P<file_hash>0x[0-9a-fA-F]{64})/versions/$", views.dataset_versions),
    re_path(r"^datasets/(?P<file_hash>0x[0-9a-fA-F]{64})/revoke/$", views.revoke_dataset),
    re_path(r"^datasets/(?P<file_hash>0x[0-9a-fA-F]{64})/reinstate/$", views.reinstate_dataset),
    re_path(r"^datasets/(?P<file_hash>0x[0-9a-fA-F]{64})/changes/$", views.dataset_changes),
    re_path(r"^datasets/(?P<file_hash>0x[0-9a-fA-F]{64})/rows/$", views.dataset_rows),
]
