# osa-public-site

Opublikowany frontend **Panelu OSA** (Orszak Selly Assist) — wewnętrznego narzędzia Fundacji Orszak Trzech Króli
do obsługi jej sklepu internetowego: zamówienia, magazyn i wysyłka, faktury, produkty i ceny, raporty sprzedaży
i licencji.

> **To nie jest oficjalny produkt Selly.** Panel OSA tworzy i utrzymuje Fundacja na własne potrzeby. Nie jest
> powiązany z firmą Selly ani przez nią wspierany; działa obok panelu sklepu Selly, korzystając z jego API
> i z konta administratora sklepu Fundacji. Nazwa „Selly” oznacza tu wyłącznie platformę, na której działa sklep.

**Strona:** https://fundacja-otk.github.io/osa-public-site/ (dostęp tylko dla osób z kontem administratora sklepu Fundacji)

## Tego repo nie edytuje się ręcznie

Zawartość jest **generowana automatycznie** z kodu źródłowego w prywatnym repo Fundacji (`Orszak-Selly-Assist`).
Każda ręczna zmiana zostanie nadpisana przy następnym wdrożeniu — poprawki rób w repo źródłowym.
Wyjątek: ten plik oraz `AGENTS.md`, `CLAUDE.md`, `.nojekyll`.

| | |
|---|---|
| Kod źródłowy | prywatne repo `Orszak-Selly-Assist` → folder aplikacji panelu |
| Wdrożenie ręczne | `scripts/deploy-panel.ps1 -Only app` w repo źródłowym (testy → build → push tutaj) |
| Wdrożenie automatyczne | GitHub Action w repo źródłowym, klucz `SITE_DEPLOY_KEY` (deploy key tego repo z prawem zapisu) |
| Wersja na stronie | stopka panelu: commit SHA repo źródłowego i data wdrożenia |
| Wycofanie | `scripts/deploy-panel.ps1 -Rollback` albo `git revert` ostatniego commitu tutaj |

## Bezpieczeństwo

Repo i strona są **publiczne**. Trafia tu wyłącznie kod frontendu — bez sekretów, kluczy API, identyfikatorów
arkuszy i danych klientów. Dane panel pobiera dopiero po zalogowaniu kontem administratora sklepu, z własnego
backendu Fundacji, który sam sprawdza uprawnienia przy każdym żądaniu.
