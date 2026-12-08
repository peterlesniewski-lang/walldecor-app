# WallDecor — Specyfikacja aplikacji budżetowo-HR (MVP)

**Data:** 2026-03-01
**Autor:** Piotr + Claude Code
**Status:** Draft MVP

## Uzupełnienie — faktury UE z Subiekta GT, 18.11.2026

Faktury od dostawców z UE (FZ/KFZ, już przeliczone na PLN) wprowadzane są **wyłącznie w Subiekcie GT**; aplikacja pobiera je przez mostek tylko do odczytu `walldecor-bridge` (pierwszy import od 2026-01-01, potem 60 dni wstecz, duplikaty pomijane). Faktury krajowe nadal przychodzą z KSeF. Kwota faktury WNT = kwota płacona dostawcy. Płatności oznaczane są w aplikacji; panel na `/finance/ksef` pokazuje, które z nich trzeba jeszcze ręcznie rozliczyć w Subiekcie — aplikacja nic do Subiektu nie zapisuje. [Plan](docs/superpowers/plans/2026-11-18-subiekt-eu-invoices-and-payment-reconciliation.md).

## Uzupełnienie — faktury spoza KSeF i wspólne AI, 10.09.2026

Zatwierdzony zakres: [plan importu i AI](docs/plans/2026-09-10-invoice-import-codex-ai.md). Wszystkie trzy zastosowania AI mają korzystać z jednej trwałej kolejki i prywatnego oficjalnego Codex CLI, dedykowanego logowania ChatGPT właściciela, `gpt-5.6-luna/low`, bez płatnego fallbacku ani narzędzi modelu. Finansowy czat korzysta ze wspólnego modelu rzeczywistych danych dashboardu; encyklopedia zachowuje uprawnienia i zakres kontekstu.

Importowane oryginały i szkice pozostają prywatne i nie zwiększają kosztów przed ręcznym zatwierdzeniem. Pełne zasady walut, duplikatów, KSeF, zamkniętych miesięcy i cofania zatwierdzenia są w planie. **Stan realizacji jest częściowy:** lokalny kod wspólnego AI sprawdzony, Linux/OAuth i pełny import nadal do wykonania. [Dokładny odbiór i bramki](docs/plans/2026-09-10-shared-ai-local-acceptance.md).

## Aktualizacja kierunku — 10.09.2026

Zatwierdzony i zrealizowany lokalnie zakres opisuje `docs/superpowers/specs/2026-09-10-finance-cashier-design.md`. W kwestiach poniżej zastępuje pierwotną specyfikację MVP; nie oznacza wdrożenia:

- Przychody wyłącznie rzeczywiste brutto, miesięczne narastająco po korektach. Zapis zastępuje poprzedni; brak danych, zero i ujemna kwota mają odrębne znaczenie. Czynny plan sprzedaży wycofany, historia zachowana. Budżety kosztów bez zmian.
- Dashboard pokazuje orientacyjną różnicę rzeczywistych przychodów i rozpoznanych kosztów brutto, nie zysk księgowy. Jawne braki i daty danych; pełny okres/r/r wymagają dat przychodów, potwierdzenia `FinancePeriodClose` i braku aktywnych oczekujących kosztów. Środki pieniężne są osobnym bieżącym stanem.
- Kasa salonu jest dziennym rozliczeniem fizycznej gotówki/kart/zwrotów/kaucji, z konfigurowalną kasą stałą i depozytami. Nie tworzy drugiego przychodu miesięcznego. Odbiór paczki i przeliczenie zawartości to oddzielne, audytowane operacje.
- Administrator uruchamia kasę po wskazaniu rachunku i potwierdzeniu policzonego otwarcia oraz źródła wpływów. Aktywny przypisany pracownik rozlicza tylko własny salon. Nie wprowadzamy automatycznej aktywacji, importu historii arkuszy, księgowania kart/banku ani nowych alokacji GLOBAL.

Warunki publikacji: zgoda właściciela, kopia SQLite, sprawdzenie migracji na kopii i odczyt po wdrożeniu. Pełne lokalne scenariusze akceptacyjne i granice korekt zawiera powyższy dokument.

---

## 1. Cel projektu

Zastąpienie arkusza Excel webową aplikacją do zarządzania budżetem firmowym oraz podstawowymi funkcjami HR. Centrum wiedzy o stanie firmy — nie narzędzie księgowe.

**Kluczowy problem do rozwiązania:** Zbyt duże nakłady ręcznej pracy przy aktualizacji danych; brak live widoku "czy lokal zarabia" i kiedy wymagana jest uwaga właściciela.

---

## 2. Struktura firmy

| Centrum kosztów | Opis |
|---|---|
| **JAG** | Salon Jagiellońska (1 pracownik) |
| **PUL** | Salon Puławska (2 pracowników); sprzedaż internetowa w Sprzedaży towaru |
| **GLOBAL** | Koszty centralne / wspólne |

**Ecommerce:** fakturowany w Subiekcie z magazynu Puławskiej, więc liczony w Sprzedaży towaru PUL. Osobny kanał ECOMMERCE wygaszony 30.11.2026 (można go przywrócić, gdy będzie potrzebny osobny obrót).

**Sprzedaż netto:** z Subiekta GT, gdy zapisane brutto salonu zgadza się z odczytem co do grosza; inaczej ręczny wpis netto dla tej kwoty brutto (30.11.2026).

**Pracownicy:**
- Prezes (Admin)
- 2 × pracownik salon Puławska (UoP)
- 1 × pracownik salon Jagiellońska (UoP)
- 1 × osoba na zleceniu (UZ)
- Zewnętrzni wykonawcy B2B (tapetowanie, malowanie, podłogi, tynki, sztukaterie) — rozliczani na FV

---

## 3. Stack techniczny

| Warstwa | Technologia |
|---|---|
| Framework | Next.js 14+ (App Router, TypeScript) |
| UI | Tailwind CSS + shadcn/ui |
| Auth | NextAuth.js |
| ORM | Prisma |
| Baza danych | **SQLite** (plik, zero konfiguracji serwera) |
| Deployment | Docker Compose na VPS OVH (Ubuntu) |
| Maintenance | Właściciel + Claude Code |

**Uzasadnienie SQLite:** skala projektu (<50 użytkowników), prostszy backup (kopiowanie pliku), brak potrzeby zarządzania serwerem bazy. Migracja do PostgreSQL możliwa przez Prisma jeśli zajdzie potrzeba.

---

## 4. Role użytkowników

| Rola | Uprawnienia |
|---|---|
| **Admin** (Prezes) | Pełny dostęp do wszystkich danych, budżetu, HR, płac |
| **Manager** | Dane obu salonów (widok wzajemny OK), zatwierdzanie urlopów, **brak** danych płacowych |
| **Pracownik** | Własne dane HR, wniosek urlopowy, wprowadzanie obrotu + wybranych kosztów swojego salonu |

---

## 5. Struktura kont (kategorie kosztów)

### Customer Acquisition
- Sklep internetowy / SEO / Linkowanie
- AdWords Obsługa Data.Rocks
- Inne IT
- AdWords Lokalnie
- AdWords
- AI
- Facebook
- Miscellaneous

### Cost of Service
- Prowizje od terminali
- Prowizje płatności
- Photoshop / Google Suite / Canva
- Pipedrive CRM
- Inne

### Office / General Administrative
- **Utrzymanie biura Jagiellońska:** Czynsz, Prąd, Śmieci
- **Utrzymanie biura Puławska:** Czynsz, Śmieci, Prąd, Internet, Telefony
- Dodatkowe / Szkolenia / Atrakcje / Inne koszty powiązane
- Zaopatrzenie / Ochrona / Drukowanie i akcesoria biurowe
- Naprawy i utrzymanie
- Meble, akcesoria, ekspozycja
- Księgowość

### Cost of Goods / Cost of Services
- **Koszty pracownicze:**
  - Aleksandra Bodecka + Dodatek Ola
  - Marcin / Justyna / Prezes / Maks Pietrasik
- **Podwykonawcy:**
  - Grzegorz Malinowski / Marcin Jezierski / Lidia Szycie
  - Jarek Piesio / Boberek / New Nest / Różański
- Logistyka i dostawy
- Wzorniki, ekspozycje etc.
- Inne koszty COS
- Purchases COS
- Prowizje (zsumowane)

### Travel
- Leasing / Paliwo / Naprawy / Posiłki / Transportation / Entertainment / Other

### Legal
- Legal & Professional Fees

### Insurance
- Ubezpieczenie auto
- Insurance Liability
- Insurance Errors & Omissions

### Other Expenses
- Penalties & Settlements
- Zakupy Allegro itp.
- Prowizje

### Other Taxes
- VAT / ZUS / Zdrowotna / CIT-8E / Dochodowy

---

## 6. Moduły MVP

### MODUŁ 1 — Finanse: Budżet
- Roczny budżet z podziałem miesięcznym per centrum kosztów
- Edycja budżetu przez admina
- Import jednorazowy struktury kont z Excela

### MODUŁ 2 — Finanse: Wykonanie
- Ręczne wprowadzanie kosztów rzeczywistych (admin + pracownik dla swojego salonu)
- Pracownik salonu wprowadza: obrót miesięczny + koszty operacyjne swojej lokalizacji
- Koszty GLOBAL — wprowadzane przez admina, nie alokowane (widoczne jako osobne centrum)
- System FK: SubiektGT INSERT — brak integracji w MVP, dane wpisywane ręcznie

### MODUŁ 3 — Dashboard KPI (live)
- **Break-even per lokal** — ile trzeba sprzedać żeby lokal "wyszedł na zero"
- **Wynik teraz (2026-12-08):** widoki miesiąc, 3 i 6 miesięcy, rok. Kierownik i pracownik widzą wyłącznie procent pokrycia kosztów (Firma, JAG, PUL), bez kwot; ADMIN widzi kwoty.
- **Plan vs Wykonanie** per kategoria per lokal
- **Rentowność per lokal** (marża)
- **Porównanie rok do roku** (poprzedni rok pełny + wcześniejsze lata jako zagregowany wynik)
- **Traffic-light status:** zielony / żółty / czerwony per kategoria budżetu

*Faza 2: korelacja z GA4 + Google Business (ruch vs przychód)*

### MODUŁ 4 — Alerty
- Zbliżające się terminy płatności (definiowane ręcznie przez admina)
- Przekroczenie budżetu kategorii (konfigurowalny próg %)

### MODUŁ 5 — HR: Baza pracowników
- Dane osobowe + stanowisko + lokalizacja + typ zatrudnienia
- Typy umów: UoP / B2B / UZ
- Umowy dodatkowe per pracownik (np. najem auta, dodatkowe UZ)
- Historia zmian wynagrodzenia i stanowiska
- Zewnętrzni B2B jako osobna sekcja (dane do FV, stawki, historia)
- **Miesięczne rozliczenie wynagrodzeń (ADMIN, 2026-09-22):** podstawa z datą obowiązywania; nadgodziny wyłącznie z zatwierdzonych wpisów kalendarza HR, z podziałem na wypłatę i czas wolny; premie i korekty z historią zmian. Rozliczenie pozostaje robocze do potwierdzenia danych kadrowej: ostateczne brutto, netto i pełny koszt pracodawcy są wpisywane osobno, aplikacja ich nie wylicza. Zatwierdzenie tworzy niezmienną wersję, a korekta tworzy nową wersję zastępującą poprzednią, więc koszt nie jest liczony podwójnie. Kolejne etapy: „Moje wynagrodzenia” (pracownik) i przekazanie kosztu do finansów/Break-even (`docs/plans/2026-09-22-payroll-data-contract.md`).

### MODUŁ 6 — HR: Czas pracy i nieobecności
- **Wnioski urlopowe:** pracownik składa → manager/admin zatwierdza
- Saldo urlopowe z automatycznym liczeniem
- Ewidencja L4 i innych nieobecności (typy: urlop wypoczynkowy, chorobowe, opieka, inne)
- **Czas pracy:** stałe godziny 11–19 + soboty 11–14 liczone jako nadgodziny (auto-kalkulacja)
- Raport miesięczny nadgodzin — gotowy do wysyłki do zewnętrznej kadrowej
- Okazjonalne nadgodziny (np. szkolenia) — manualne dodanie

---

## 7. Model danych — główne encje

```
CostCenter        (JAG | PUL | GLOBAL)
AccountCategory   (główna kategoria)
  └── SubCategory (podkategoria)

BudgetEntry       (year, month, subCategory, costCenter, amount)
ActualEntry       (year, month, subCategory, costCenter, amount, note, enteredBy)

Revenue           (year, month, costCenter, channel, amount)
  channel:        SALON | MONTAZ (ECOMMERCE wygaszony — sprzedaż internetowa w SALON PUL)

Employee
  ├── Contract[]          (type: UOP|B2B|UZ, startDate, endDate, salary)
  ├── AdditionalContract[] (type, description, startDate, endDate, value)
  ├── SalaryHistory[]
  ├── LeaveRequest[]
  ├── LeaveBalance
  └── WorkTimeRecord[]    (date, regularHours, overtimeHours, note)

User              (linked to Employee, role: ADMIN|MANAGER|EMPLOYEE)
PaymentReminder   (name, amount, dueDate, costCenter, recurring)
```

---

## 8. Dane historyczne do migracji

| Zakres | Format |
|---|---|
| Rok poprzedni (2025) | Pełne dane miesięczne — do migracji |
| Wcześniejsze lata | Tylko wynik roczny — do porównania YoY |

Dane w Excelu mają ustaloną strukturę — migracja powinna być wykonalna przez import CSV/XLSX.

---

## 9. Cykl budżetowy

- **Typ:** Roczny z podziałem miesięcznym
- **Kierunek:** Top-down (budżet ustala admin/prezes)
- **Aktualizacja wykonania:** Ręcznie, docelowo raz w miesiącu
- **Brak rolling forecast** w MVP — jeden zatwierdzon budżet na rok

---

## 10. Integracje

| System | Status |
|---|---|
| SubiektGT INSERT | Odczyt przez mostek `walldecor-bridge`: przychody (sprzedaż) i faktury zakupu UE; bez zapisu do Subiekta |
| GA4 | Faza 2 |
| Google Business | Faza 2 |
| Zewnętrzna kadrowa | Brak integracji — eksport raportu PDF/Excel do wysyłki ręcznej |
| OCR dokumentów kadrowych | Faza 3 (perspektywa) |

---

## 11. Poza zakresem MVP

- Moduł rekrutacyjny
- Integracja z systemem FK
- Integracja GA4 / Google Business
- OCR dokumentów
- Obsługa walut obcych
- Alokacja kosztów GLOBAL do lokalizacji (GLOBAL zostaje jako osobne centrum)

---

## 12. Fazy realizacji

```
FAZA 1 — Core finansowy
  Struktura kont, budżet roczny/miesięczny, wprowadzanie wykonania, migracja danych

FAZA 2 — Dashboard i KPI
  Live dashboard, break-even, plan vs real, alerty, YoY

FAZA 3 — HR podstawowy
  Baza pracowników, urlopy, saldo urlopowe, L4

FAZA 4 — HR: Czas pracy
  Ewidencja nadgodzin, raport miesięczny, soboty auto

FAZA 5 — Integracje
  GA4, Google Business, ewentualny import z SubiektGT
```

---

## 13. Deployment

- **Serwer:** VPS OVH, Ubuntu
- **Metoda:** Docker Compose
- **Backup bazy:** Automatyczny backup pliku SQLite (cron + kopia na zewnątrz)
