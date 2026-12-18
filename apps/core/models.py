from django.db import models


class ValidatedModel(models.Model):
    """Run model and field validation on every save, including programmatic writes."""

    class Meta:
        abstract = True

    def save(self, *args, **kwargs):
        self.full_clean()
        return super().save(*args, **kwargs)
