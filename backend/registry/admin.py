from django.contrib import admin

from .models import Alert, Dataset, Researcher

admin.site.register(Researcher)
admin.site.register(Dataset)
admin.site.register(Alert)
