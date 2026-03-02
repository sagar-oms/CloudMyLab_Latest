from django.core.management.base import BaseCommand


class Command(BaseCommand):
    help = "Seed development data skeleton (products, QA templates, test users)."

    def handle(self, *args, **options):
        self.stdout.write(self.style.WARNING("seed_dev skeleton executed."))
        self.stdout.write("No data seeded yet. Populate in upcoming weeks.")
