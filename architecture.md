# Architecture — Schemat bazy danych WallDecor

**ORM:** Prisma | **Baza:** SQLite | **Plik:** `walldecor.db`

## Zasady obsługi klienta, pytania i szkolenie — 08.12.2026 (gałąź `feature/knowledge-training`, lokalnie)

Migracja `20261208090000_knowledge_rules_training` dodaje wyłącznie nowe tabele. Tabela `Article` nie zmienia się; kategoria `customer-service` jest nową wartością istniejącego pola tekstowego, a procedury obsługi klienta to zwykłe rekordy `Article` typu procedura (widoczność PUBLIC).

Wiedza:
- `KnowledgeRule`: jedna zasada — klucz, temat (`src/lib/knowledge/topics.ts`), tytuł, treść, opcjonalna wartość `value`/`valueTo` z jednostką, źródło, widoczność `public | manager`, stan `active | archived`, numer wersji i autor ostatniej zmiany. Zasada dostawcy ma `supplierId` + `supplierField` (jedno pole na dostawcę).
- `KnowledgeRuleVersion`: pełny stan zasady w danej wersji z autorem, datą i opisem zmiany. Każdy zapis zasady dopisuje wiersz.
- `KnowledgeRuleArticle`: powiązanie zasady z procedurą (wiele do wielu).
- `KnowledgeSupplier`: dostawca z listy „Dostawcy”; jego pola są zasadami.
- `ArticleVersion`: stan artykułu lub procedury sprzed zmiany treści, z autorem i datą.

Pytania i quizy:
- `Quiz`: klucz (Q1–Q7, cztery sprawdziany zasad obsługi, FINAL), tematy, liczba pytań, próg, limit prób na dzień.
- `QuizQuestion`: `choice | multi | numeric`; wskazuje zasadę (`ruleId`) albo procedurę i numer kroku (`articleId`, `stepNo`). Pytanie liczbowe ma `answerExpr` liczone z wartości zasady w chwili losowania i oceniania, więc zmiana wartości zmienia poprawną odpowiedź bez edycji pytania. Stan `active | review | retired`; losowane są tylko `active`.
- `QuizQuestionProposal`: propozycja nowej treści pytania zdjętego z quizów (z Claude API albo wpisana ręcznie). Do quizu trafia wyłącznie przez zatwierdzenie przez ADMIN.
- `QuizAttempt`: podejście z wylosowanym zestawem, odpowiedziami i wynikiem; `attemptDay` (dzień w strefie Europe/Warsaw) pilnuje limitu dwóch prób dziennie; `source = manual` to zaliczenie wpisane przez opiekuna.
- `KnowledgeChangeNotice`: informacja o zmianie zasady dla osoby, która zaliczyła już temat, z jednym pytaniem kontrolnym.

Szkolenie:
- `TrainingPlan` + `TrainingPlanStep`: plan dzień po dniu; krok może wskazywać quiz (`quizKey`), a dzień wymagać zaliczonych quizów (`gateQuizKeys`).
- `TrainingEnrollment`: osoba na planie, opiekun, salon, data startu, stan `active | ready | stopped`.
- `TrainingStepProgress`: odhaczony krok — `done` albo `waived` (quiz zostawiony do zrobienia w aplikacji, nie blokuje planu), data faktyczna, znacznik `outsideApp`, kto zapisał.
- `TrainingAssessment`: ocena odpowiedzi mailowej, oferty albo symulacji (lista 8 punktów w `checklistJson`).
- `TrainingGoal`: cele po 30, 40, 60 i 90 dniach.

Niezmienniki po stronie serwera: quiz końcowy i krok symulacji nie dają się odhaczyć ręcznie ani zbiorczo (`isAppOnlyStep`); krok symulacji zalicza tylko zapis zdanej symulacji; próg liczony bez zaokrągleń (33/40 nie zalicza 85%).

## Wspólne AI i import faktur — 10.09.2026 (w trakcie, lokalnie)

Migracja `20260910180000_shared_ai_queue` dodaje wyłącznie dwie tabele; nie zmienia istniejących kwot ani dokumentów:

- `AiJob`: właściciel `User` (FK RESTRICT), rodzaj FINANCE_CHAT/WIKI_CHAT/INVOICE_EXTRACT, stan, przygotowany kontekst JSON i zwalidowany wynik, kontrolowany kod błędu, priorytet, licznik prób oraz ogrodzone tokenem prawo wykonawcy do zadania. Klucz `(ownerUserId, idempotencyKey)` gwarantuje jeden zapis dla powtórzonego żądania. Częściowy indeks SQLite dopuszcza najwyżej jeden RUNNING.
- `AiQueueLease`: jeden rekord `shared-ai`, identyfikator wykonawcy, losowy token blokady, termin ważności i powód globalnej pauzy AUTH/QUOTA/MODEL_UNAVAILABLE. Transakcja najpierw uzyskuje blokadę zapisu SQLite, dopiero potem pobiera aktualny czas do oceny terminu. Stary wynik nie może nadpisać nowego wykonania.

Czaty mają priorytet przed kolejną fakturą. API sprawdza aktualną rolę, aktywność i wymaganą zmianę hasła; odczyt zadania wyłącznie dla właściciela. ADMIN ma trzy rodzaje, MANAGER tylko encyklopedię. Próby przerwane przez restart można wznowić najwyżej trzy razy automatycznie; jawne ponowienie rozpoczyna nowy cykl. Własne QUEUED wolno ponowić również podczas globalnej pauzy, bez znajomości zadania innego użytkownika.

FK właściciela pozostaje RESTRICT: endpoint usuwania konta zwraca 409 przy historii AI, również po równoległym enqueue. Dezaktywacja nie kasuje historii. Prywatny runtime trzyma wspólny plik blokady OAuth przez FD 9, przekazując go jako FD 3 do potomnego CLI; lokalny test przekazania deskryptora nie zastępuje wymaganej próby rzeczywistego flock na Linuksie.

`loadActualDashboardModel` jest współdzielonym finansowym loaderem dashboardu i czatu. Nie pobiera sald, należności, alertów ani kursów. Kontekst AI jest jawną projekcją agregatów z zachowaniem null/zero, dat pokrycia i kompletności. API czatu finansowego wymaga jawnego roku i miesiąca; odzyskanie klucza żądania nie przelicza kontekstu na nowo.

Prywatny wykonawca nie łączy się z SQLite. Wąskie API `/api/internal/ai-worker` przyjmuje osobny klucz wykonawcy i przekazuje przygotowany kontekst oraz schemat, nigdy dowolne zapytania SQL/ścieżki. Proces Codex ma oddzielną białą listę środowiska, przypięty model i katalog bez narzędzi, a ślady uruchomienia trafiają do katalogu tymczasowego. OAuth pozostaje wyłącznie w prywatnym runtime. Po stronie systemu konieczna jest dodatkowa blokada procesu na wolumenie OAuth, trzymana aż do zakończenia procesu potomnego.

Stan odbioru i pozostały zakres szkiców/załączników/finansów: [plan importu i AI](docs/plans/2026-09-10-invoice-import-codex-ai.md). Lokalny test bez logowania nie zastępuje bramki Linux + rzeczywisty OAuth.

## Fundament szkiców faktur — 11.09.2026 (lokalnie)

Addytywna migracja `20260911150000_invoice_import_drafts` nie zmienia istniejących faktur ani kosztów. Dodaje:

- `InvoiceImportBatch`: właściciel i czas utworzenia paczki.
- `InvoiceAttachment`: unikalny klucz magazynu oraz SHA-256, oryginalna nazwa, MIME, rozmiar i liczba stron PDF, stan STAGED/READY/STORAGE_ERROR. READY wymaga poprawnych limitów; obrazy nie mają liczby stron PDF.
- `InvoiceImportDraft`: jeden szkic na załącznik, wersja danych, osobna rewizja odczytu, JSON częściowych danych i nazw pól ręcznych, aktualne zadanie AI oraz trwałe unikalne powiązanie z fakturą. Stany OPEN/APPROVED/ARCHIVED. Po pierwszym przypisaniu `invoiceId` trigger blokuje jego wyzerowanie lub zmianę.
- `InvoiceDraftAudit`: niezmienny audyt operacji z aktorem i opcjonalnym zadaniem AI. Unikalna para aktor/klucz idempotencji przechowuje hash żądania i rezultat operacji. UPDATE i DELETE audytu blokują triggery.

Relacje mają FK RESTRICT. Nie ma kaskadowego usuwania historii. Odczyt AI może proponować dokładnie 12 pól; ręcznie ustawione `null` także jest chronione, a przeliczenie PLN i klasyfikacja nie należą do pól AI. Świeży łańcuch i migracja wcześniejszego łańcucha zweryfikowane na syntetycznych bazach, wraz z integralnością i zachowaniem dotychczasowych danych. Sam schemat nie oznacza ukończenia uploadu/finansowego przebiegu.

## Faktury zakupu z Subiekta GT — 18.11.2026 (bez migracji)

`KsefInvoice.source` przyjmuje dodatkowo wartość `"SUBIEKT"`; `externalId` = `subiekt:<dok_Id>` (unikalny jak numer KSeF). Importowane są wyłącznie faktury zagraniczne (FZ/KFZ bez numeru KSeF i bez polskiego NIP); kwoty w PLN z Subiekta (`currency = "PLN"`, kurs w `currencyConversionNote`). KFZ → `documentStatus = "CORRECTION"` z `correctsInvoiceId`, bez automatycznej klasyfikacji. Stan importu w `AppSetting`: `subiekt_purchases.last_import_at`, `.last_import_message`, `.backfill_done`. Uzgodnienie płatności jest liczone na żądanie i niczego nie zapisuje.

### Rozliczenia dokumentów dostawców (2026-12-30, migracja `20261230200000_invoice_settlements`)

```prisma
model InvoiceSettlement {
  id              String   @id @default(cuid())
  invoiceId       String   // dokument, którego kwotę pozostałą zmniejsza rozliczenie
  kind            String   // PAYMENT (płatność; ujemna na korekcie = zwrot od dostawcy) | OFFSET (korekta na poczet faktury)
  amount          Float    // w walucie dokumentu, ze znakiem dokumentu
  settledAt       DateTime
  creditInvoiceId String?  // OFFSET: zaliczona korekta
  accountId       String?  // PAYMENT z konta
  accountAmount   Float?   // ile zeszło z konta, w walucie konta; tyle wraca przy cofnięciu
  createdBy       String
  createdAt       DateTime @default(now())
}
model KsefInvoice {
  settledAmount Float @default(0) // suma rozliczeń dokumentu (dla korekty ujemna)
  // paidFromAccountId, paidFromAmount: nieużywane od tej migracji (przeniesione do InvoiceSettlement)
}
```

Kwota pozostała dokumentu = `grossAmount − settledAmount`, z wyjątkiem `paymentStatus = PAID`, który zawsze oznacza zero (statusy sprzed rozliczeń i nadane automatycznie nie mają wierszy). Wyłączny zapis: `src/lib/finance/invoice-settlements.ts`; w jednej transakcji tworzy wiersz, przelicza `settledAmount`, `paymentStatus` (UNPAID → PARTIAL → PAID) i `paidAt`, a przy płatności z konta zmienia saldo i dopisuje `CashBalanceHistory`. Kompensata (`OFFSET`) zmienia oba dokumenty: fakturę o `+amount`, korektę o `−amount`. Cofnięcie usuwa wiersz (ślad zostaje w `CostAuditLog`: `settlement.payment`, `settlement.offset`, `settlement.undo`). Końcówki: `POST /api/finance/ksef/invoices/[id]/settlements`, `DELETE /api/finance/ksef/settlements/[id]`; `PATCH …/payment` i `POST …/bulk-payment` płacą kwotę pozostałą albo cofają wszystkie rozliczenia. Migracja przeniosła płatności zapisane 29–30.12.2026 w `paidFromAccountId` / `paidFromAmount` do `InvoiceSettlement`.

### Płatność faktury z konta (2026-12-29, migracja `20261229120000_invoice_payment_account`)

```prisma
model KsefInvoice {
  paidFromAccountId String?  // konto, z którego zeszła płatność
  paidFromAmount    Float?   // kwota w walucie konta, do zwrotu przy cofnięciu płatności
  // ruleMatchStatus: NO_RULE | MATCHED | CONFLICT | EXCEPTION (ręczna klasyfikacja wbrew regule dostawcy)
}
model CashBalanceHistory {
  reason    String?  // null = saldo wpisane ręcznie; INVOICE_PAYMENT | INVOICE_PAYMENT_REVERSAL
  invoiceId String?  // faktura, której płatność zmieniła saldo
}
```

Ręczne oznaczenie faktury jako zapłaconej (`PATCH …/invoices/[id]/payment`, `POST …/invoices/bulk-payment`) z wybranym kontem pomniejsza `CashAccount.balance` o kwotę faktury i dopisuje wpis historii w tej samej transakcji; cofnięcie płatności zwraca zapisaną kwotę na to samo konto. Konta dozwolone: aktywne, bez `SalonCashSettings` (`PAYMENT_ACCOUNT_WHERE`). Saldo zostaje bez zmian dla faktury częściowo zapłaconej i dla faktury w walucie innej niż konto bez przeliczenia na PLN. Statusy nadawane automatycznie (XML z KSeF, brak terminu, szkic importu) nie zmieniają sald. Logika: `src/lib/finance/invoice-payment-account.ts`. Pola nie mają relacji w bazie (konta nie są usuwane, tylko wyłączane).

## Późniejsze powiązanie KSeF — 12.09.2026 (lokalnie)

Addytywna migracja `20260911190000_invoice_ksef_reconciliation` dodaje `InvoiceKsefReconciliation`: niezmienne powiązanie numeru KSeF ze szkicem, wersję, ograniczony snapshot/hash i zachowany prywatny XML. Relacje RESTRICT i triggery chronią tożsamość oraz audyt; tabela `WITHOUT ROWID` blokuje także obchodzenie ochrony przez alternatywne aliasy SQLite. Testy obejmują rzeczywisty klient Prisma.

- Synchronizacja pobiera XML poza transakcją, następnie uzyskuje wspólną rezerwację zapisu i ponownie sprawdza uprawnienia oraz dopasowanie. Obserwacja nie zmienia `KsefInvoice`, `CostEvent`, klasyfikacji ani załącznika. Zgodny snapshot jest idempotentny; nowe różnice zwiększają wersję szkicu i linku oraz dopisują audyt.
- Status jest wyliczany z aktualnych danych: MATCHED, CONFLICT, KEPT_LOCAL lub APPLIED_TO_DRAFT. Hash danych objętych świadomym KEEP uniemożliwia zachowanie nieaktualnej zgody po zmianie kwoty/płatności. Dokument KSeF non-ACTIVE zawsze wymaga osobnej obsługi.
- GET/POST `/api/finance/invoice-import/drafts/[id]/ksef` wymagają świeżego aktywnego ADMIN-a. POST sprawdza obie wersje i klucz idempotencji; zapis decyzji, danych szkicu i audytu jest atomowy. APPLY wymaga OPEN; nie tworzy kosztu. Zatwierdzenie sprawdza wszystkie nierozstrzygnięte linki wewnątrz swojej transakcji.
- DTO porównania i paginowane podsumowania list wybierają tylko potrzebne pola, bez XML. Listy sumujące kwoty nie pobierają snapshotów. Koszt zatwierdzony przed konfliktem pozostaje aktywny, dopóki administrator jawnie go nie cofnie.

## Przychody z Subiekta GT — 02.11.2026

Implementacja lokalna (gałąź `feat/subiekt-bridge-revenue`); wdrożenie wymaga mostka walldecor-bridge i zmiennych `SUBIEKT_BRIDGE_*`.

- `SubiektRevenueSnapshot`: ostatni odczyt sprzedaży brutto/netto z mostka Subiekta per `year`/`month`/`warehouseSymbol`/`kind` (`TOWAR`|`USLUGA`); unikalność po tych czterech polach. `costCenterId`/`channel` to wynik mapy `SUBIEKT_BRIDGE_WAREHOUSE_MAP` (null = magazyn nieprzypisany, pokazywany jako ostrzeżenie). Klucz po magazynie, nie po centrum, żeby zmiana mapy nie wymagała ponownego odczytu i nie gubiła magazynów spoza mapy. `fetchedAt`, `sourceHash` (sha256 wiersza z mostka).
- `Revenue` zmienia się wyłącznie przez „Zastosuj” (ADMIN), tą samą ścieżką co edycja ręczna (`upsertRevenueEntry`, walidacja `RevenueEntrySchema`); `asOfDate` = ostatni dzień zamkniętego miesiąca albo dzisiaj dla bieżącego.
- `AppSetting`: `subiekt_bridge.last_fetch_at`, `subiekt_bridge.last_error`, `subiekt_bridge.last_error_at`, `subiekt_bridge.auto_sync_slot`, `subiekt_bridge.auto_sync_status`, `subiekt_bridge.auto_sync_message`.

## Aktualizacja finansów i kasy — 10.09.2026

Implementacja lokalna; wdrożenie wymaga osobnego odbioru. Źródłem bieżącego schematu jest `prisma/schema.prisma`; starsze diagramy i przykłady poniżej dokumentują pierwotny MVP.

- `Revenue.asOfDate String?`: data ISO stanu narastającego w miesiącu; brak danych historycznych pozostaje `null`. Unikalność rok/miesiąc/centrum/kanał bez zmian. `RevenueBudget` zachowane wyłącznie historycznie; budżety kosztowe nietknięte.
- `SalonCashSettings`: jeden rekord PUL/JAG, unikalny `cashAccountId`, data/saldo startowe, cel kasy stałej i wersja. Rachunek wybiera administrator jawnie.
- `CashDailyReport`: unikalny salon/dzień, status DRAFT/CLOSED, wersja, otwarcie, wpływy i policzona gotówka, zamrożone wartości rozliczenia i celu, klucz zamknięcia. Częściowy indeks SQLite dopuszcza najwyżej jeden szkic na salon.
- `CashDailyOperation`: zwrot sprzedaży, przyjęcie/zwrot kaucji, metoda CASH/CARD, dodatnia kwota, dokument, anulowanie zamiast fizycznego usunięcia.
- `CashDeposit`: najwyżej jeden na raport; WAITING → RECEIVED → VERIFIED/DISCREPANCY; VOID zachowuje ślad wycofanej paczki. Oddzielne daty/aktorzy odbioru i przeliczenia oraz rachunek docelowy.
- `CashierAuditLog`: niezmieniane wpisy przed/po z aktorem, czasem i powodem. Korekta raportu dopuszczalna wyłącznie przed późniejszym raportem i odbiorem paczki; poprzednie wartości pozostają w audycie.

Nowe kwoty: `Int` w groszach, walidowane do 2 147 483 647; aktualizacja dotychczasowego `CashAccount.balance` i `CashBalanceHistory` w tej samej transakcji. Zamknięcie zmienia rachunek o policzona minus otwarcie; depozyt nadal należy do tego salda. Odbiór przenosi zadeklarowaną kwotę, przeliczenie dopisuje tylko różnicę. Kasa nie dopisuje miesięcznego `Revenue` i nie księguje automatycznie kart, banku ani płatności KSeF.

Dostęp kasy jest ustalany na każdym żądaniu z bieżącego `User.employeeId → Employee.costCenterId`, aktywności i roli; nie z samego JWT. ADMIN obie kasy, EMPLOYEE tylko swój PUL/JAG. Stare API rachunków blokuje ręczne saldo/dezaktywację rachunku zarządzanego przez kasę i dezaktywację odbiorcy nieprzeliczonej paczki.

Migracja: `prisma/migrations/20260910070000_finance_actuals_cashier/migration.sql` — wyłącznie addytywna, bez backfillu dat i bez automatycznej aktywacji. Sprawdzenie pełnego łańcucha/upgrade: `node scripts/validate-finance-migrations.mjs`. Szczegóły kontraktu w `docs/superpowers/specs/2026-09-10-finance-cashier-design.md`.

---

## Diagram relacji (uproszczony)

```
CostCenter ──────────────────────────────────────────┐
     │                                               │
     ├── BudgetEntry (plan)                          │
     ├── ActualEntry (wykonanie)                     │
     └── Revenue (przychody)                         │
                                                     │
SubCategory ──┬── BudgetEntry                        │
              └── ActualEntry                        │
AccountCategory ──── SubCategory                     │
                                                     │
Employee ────────────────────────────────────────────┘
     │   (belongs to CostCenter)
     ├── Contract[]
     ├── AdditionalContract[]
     ├── SalaryHistory[]
     ├── LeaveRequest[]
     ├── LeaveBalance[]
     └── WorkTimeRecord[]

User ──── Employee (1:1, opcjonalne)
```

### Operacje / Playbook

```
OperationArea ── OperationModule ── ChecklistTemplate ── ChecklistTemplateItem
                                            │
                                            └── ChecklistRun ── ChecklistRunItem

Article(type="procedure") ── linked by procedureId ── ChecklistTemplateItem / ChecklistRunItem
```

Operacje używają istniejącego modelu `Article` jako źródła instrukcji how-to (`type = "procedure"`). Szablony i wykonania mają własne tabele, bo są danymi operacyjnymi, a nie treścią wiki.

---

## Tabele (Prisma schema)

### User
```prisma
model User {
  id                 String    @id @default(cuid())
  username           String?   @unique  // login (backfill z e-maila przy pierwszym logowaniu)
  email              String    @unique
  name               String
  role               Role      @default(EMPLOYEE)
  passwordHash       String
  mustChangePassword Boolean   @default(false) // wymuś zmianę hasła po utworzeniu/resecie
  passwordChangedAt  DateTime?                  // znacznik ostatniej zmiany hasła
  employee           Employee? @relation(fields: [employeeId], references: [id])
  employeeId         String?   @unique
  createdAt          DateTime  @default(now())
  updatedAt          DateTime  @updatedAt

  actualEntries ActualEntry[]
}

enum Role {
  ADMIN
  MANAGER
  EMPLOYEE
}
```

**Logowanie po loginie (username), nie e-mailu:** `LoginSchema` (`src/lib/validations/auth.ts`) przyjmuje `username` + `password`, a `src/lib/auth.ts` wyszukuje użytkownika po `username`. Fallback dla kont starszych (bez `username`) porównuje wpisany login ze znormalizowaną częścią lokalną e-maila (`normalizeEmailLocalPart` w `src/lib/accounts/policy.ts`) i uzupełnia `username` przy pierwszym udanym logowaniu. Konta tworzone/resetowane przez ADMIN dostają jednorazowe hasło tymczasowe (`generateTemporaryPassword` w `src/lib/accounts/security.ts`) i flagę `mustChangePassword: true` — middleware `src/proxy.ts` przekierowuje takich użytkowników na `/change-password` (403 dla `/api/*`).

---

### CostCenter
```prisma
model CostCenter {
  id          String  @id  // "JAG" | "PUL" | "GLOBAL"
  name        String
  description String?

  budgetEntries  BudgetEntry[]
  actualEntries  ActualEntry[]
  revenues       Revenue[]
  employees      Employee[]
  reminders      PaymentReminder[]
}
```

---

### AccountCategory + SubCategory
```prisma
model AccountCategory {
  id           String        @id @default(cuid())
  name         String        @unique  // np. "Customer Acquisition"
  order        Int           // kolejność wyświetlania
  subCategories SubCategory[]
}

model SubCategory {
  id         String          @id @default(cuid())
  name       String          // np. "AdWords"
  order      Int
  categoryId String
  category   AccountCategory @relation(fields: [categoryId], references: [id])

  budgetEntries BudgetEntry[]
  actualEntries ActualEntry[]
}
```

---

### BudgetEntry — Plan budżetu
```prisma
model BudgetEntry {
  id            String      @id @default(cuid())
  year          Int
  month         Int         // 1–12
  amount        Decimal     @default(0)

  costCenterId  String
  costCenter    CostCenter  @relation(fields: [costCenterId], references: [id])
  subCategoryId String
  subCategory   SubCategory @relation(fields: [subCategoryId], references: [id])

  createdAt     DateTime    @default(now())
  updatedAt     DateTime    @updatedAt

  @@unique([year, month, costCenterId, subCategoryId])
}
```

---

### Operations Playbook

```prisma
model OperationArea {
  id          String  @id @default(cuid())
  name        String
  slug        String  @unique
  description String?
  order       Int     @default(0)
}

model OperationModule {
  id          String @id @default(cuid())
  areaId      String
  name        String
  slug        String @unique
  description String?
  order       Int    @default(0)
}

model ChecklistTemplate {
  id          String  @id @default(cuid())
  moduleId    String
  name        String
  description String?
  active      Boolean @default(true)
}

model ChecklistTemplateItem {
  id             String @id @default(cuid())
  templateId     String
  title          String
  description    String?
  order          Int
  procedureId    String? // Article.id, aplikacja wymusza Article.type="procedure"
  defaultOwnerId String?
  dueDayOffset   Int?
}

model ChecklistRun {
  id          String @id @default(cuid())
  templateId  String
  name        String
  periodYear  Int
  periodMonth Int?
  status      String @default("open") // open | closed | archived
  createdById String
}

model ChecklistRunItem {
  id             String @id @default(cuid())
  runId          String
  templateItemId String?
  title          String
  description    String?
  order          Int
  procedureId    String?
  ownerId        String?
  status         String @default("todo") // todo | in_progress | blocked | done
  note           String?
  recurring      Boolean @default(true) // false = zadanie jednorazowe, nie kopiuje się do następnego miesiąca
  completedAt    DateTime?
  completedById  String?
}
```

Pierwszy seed: `Finanse -> Koniec miesiąca -> Księgowość - koniec miesiąca`, 13 zadań i kilka procedur how-to jako `Article.type = "procedure"`.

Nowe wykonanie (`POST /api/operations/runs`) kopiuje zadania z ostatniego wykonania tego samego szablonu (tylko `recurring = true`, status i notatki wyzerowane). Szablon jest użyty tylko, gdy nie ma jeszcze żadnego wykonania. Duplikat (ten sam szablon i miesiąc) zwraca 409 z `runId` istniejącego wykonania — sprawdzany w kodzie, bez unikalnego indeksu (`periodMonth` bywa NULL, a dane produkcyjne mogą już zawierać duplikaty).

---

### ActualEntry — Wykonanie budżetu
```prisma
model ActualEntry {
  id            String      @id @default(cuid())
  year          Int
  month         Int         // 1–12
  amount        Decimal
  note          String?

  costCenterId  String
  costCenter    CostCenter  @relation(fields: [costCenterId], references: [id])
  subCategoryId String
  subCategory   SubCategory @relation(fields: [subCategoryId], references: [id])
  enteredById   String
  enteredBy     User        @relation(fields: [enteredById], references: [id])

  createdAt     DateTime    @default(now())
  updatedAt     DateTime    @updatedAt

  @@unique([year, month, costCenterId, subCategoryId])
}
```

---

### Revenue — Przychody
```prisma
model Revenue {
  id           String        @id @default(cuid())
  year         Int
  month        Int
  amount       Decimal
  channel      RevenueChannel

  costCenterId String
  costCenter   CostCenter    @relation(fields: [costCenterId], references: [id])

  createdAt    DateTime      @default(now())
  updatedAt    DateTime      @updatedAt

  @@unique([year, month, costCenterId, channel])
}

enum RevenueChannel {
  SALON       // sprzedaż towaru (Subiekt: TOWAR)
  MONTAZ      // montaż (Subiekt: USLUGA)
  ECOMMERCE   // wygaszony 30.11.2026 — sprzedaż internetowa jest w SALON PUL (COST_CENTER_CHANNELS)
}
```

---

### Employee — Pracownik
```prisma
model Employee {
  id           String     @id @default(cuid())
  firstName    String
  lastName     String
  email        String?    @unique
  phone        String?
  pesel        String?
  address      String?
  position     String
  startDate    DateTime
  endDate      DateTime?
  isActive     Boolean    @default(true)

  costCenterId String
  costCenter   CostCenter @relation(fields: [costCenterId], references: [id])

  contracts          Contract[]
  additionalContracts AdditionalContract[]
  salaryHistory      SalaryHistory[]
  leaveRequests      LeaveRequest[]
  leaveBalances      LeaveBalance[]
  workTimeRecords    WorkTimeRecord[]
  user               User?

  createdAt    DateTime   @default(now())
  updatedAt    DateTime   @updatedAt
}
```

---

### Contract — Umowa główna
```prisma
model Contract {
  id           String         @id @default(cuid())
  type         ContractType
  startDate    DateTime
  endDate      DateTime?
  salary       Decimal        // brutto dla UOP, netto/stawka dla B2B/UZ
  salaryNote   String?

  employeeId   String
  employee     Employee       @relation(fields: [employeeId], references: [id])

  createdAt    DateTime       @default(now())
}

enum ContractType {
  UOP   // Umowa o pracę
  B2B   // Działalność gospodarcza / faktura
  UZ    // Umowa zlecenie
}
```

---

### AdditionalContract — Umowy dodatkowe
```prisma
model AdditionalContract {
  id          String   @id @default(cuid())
  type        String   // np. "Najem auta", "UZ dodatkowa"
  description String?
  startDate   DateTime
  endDate     DateTime?
  value       Decimal
  note        String?

  employeeId  String
  employee    Employee @relation(fields: [employeeId], references: [id])

  createdAt   DateTime @default(now())
}
```

---

### SalaryHistory — Historia wynagrodzeń
```prisma
model SalaryHistory {
  id          String   @id @default(cuid())
  validFrom   DateTime
  validTo     DateTime?
  salary      Decimal
  note        String?  // np. "Podwyżka", "Awans"

  employeeId  String
  employee    Employee @relation(fields: [employeeId], references: [id])

  createdAt   DateTime @default(now())
}
```

---

### Payroll — miesięczne rozliczenia wynagrodzeń (2026-09-22)

Nowe tabele (kwoty w groszach `Int`); `SalaryHistory` powyżej to model historyczny, nieużywany przez rozliczenia.

```
Employee 1─* PayrollBaseSalary        (effectiveFrom "YYYY-MM-DD", basis MONTHLY_GROSS|HOURLY_GROSS, append-only + revoke)
Employee 1─* PayrollSettlement        (@@unique employeeId+year+month, status DRAFT|APPROVED, revision)
PayrollSettlement 1─* PayrollOvertimeLine      (snapshot TimeEntry z overtimeMinutes>0; resolution PAYOUT|TIME_OFF)
PayrollSettlement 1─* PayrollAdjustment        (BONUS>0 | CORRECTION≠0, soft delete)
PayrollSettlement 1─* PayrollSettlementVersion (niezmienna; supersededAt; partial UNIQUE employeeId+year+month WHERE supersededAt IS NULL)
PayrollSettlement 1─* PayrollAuditEvent        (append-only; employeeId zawsze, settlementId null dla zdarzeń podstawy)
```

Ochrona w bazie (migracja `20260922120000_hr_payroll_settlements`): CHECK-i (netto ≤ brutto, statusy, kwoty),
triggery blokujące UPDATE/DELETE wersji i audytu, DELETE rozliczeń, edycję zatwierdzonego rozliczenia i jego pozycji.
Kontrakt odczytu dla finansów i ekranu pracownika: `src/lib/payroll/contracts.ts`.

#### Koszt pracodawcy i podział na salony (2026-09-30, #21)

```
PayrollEmployerRate   (settlementType UOP|UZ|ZARZAD, effectiveFrom "YYYY-MM", stawki w punktach bazowych; append-only + revoke)
Employee 1─1 PayrollCostProfile   (withoutFunds — bez FP/FGŚP, withoutContributions — bez składek pracodawcy)
Employee 1─* PayrollCostSplit     (effectiveFrom "YYYY-MM", jagPercent 0–100, PUL = reszta; append-only + revoke)
PayrollSettlement.employerCostSource          CALCULATED | OVERRIDDEN
PayrollSettlementVersion.employerCostSource   ENTERED (sprzed #21) | CALCULATED | OVERRIDDEN
PayrollSettlementVersion.employerRatesJson    stawki i zwolnienia użyte do wyliczenia
PayrollSettlementVersion.costAllocationJson   [{ costCenterId: JAG|PUL, amountGrosze }]
```

Koszt pracodawcy = brutto z listy płac + każda składka pracodawcy zaokrąglona osobno do grosza (`src/lib/payroll/employer-cost.ts`).
Rodzaj rozliczenia wynika z `Employee.employmentType` (UoP → UOP, UZ → UZ, Zarząd → ZARZAD; B2B i pozostałe poza listą płac).
Bez wpisu w `PayrollEmployerRate` obowiązują stawki domyślne z kodu. Osoba w GLOBAL musi mieć podział, inaczej zatwierdzenie jest blokowane.
Finanse czytają `getMonthlyEmployerCosts` (zatwierdzona wersja albo szacunek — od #43 z ostatniego zatwierdzonego miesiąca, inaczej z podstawy × stawki) przez `src/lib/finance/employer-costs.ts`;
koszt wchodzi do wyniku firmy/salonów i progu rentowności jako koszt stały od 04/2026 do bieżącego miesiąca.

#### Arkusz miesiąca i numer listy płac (2026-11-24, #42)

```
PayrollMonth   (@@id year+month; listReference ≤ 200 znaków albo NULL, updatedById, updatedAt)
```

Migracja `20261124120000_payroll_month` (CHECK-i roku, miesiąca i długości numeru). Numer listy płac jest cechą miesiąca:
edytowalny w każdej chwili (`PUT /api/hr/payroll/months/[month]`), nie tworzy wersji; przy zatwierdzeniu z arkusza
kopiowany do `PayrollSettlementVersion.payrollOfficeReference`.
Podpowiedź kwot (`src/lib/payroll/carryover.ts`) jest liczona przy odczycie arkusza i **nie** jest zapisywana w bazie.
`settleEmployeeMonth` (`service.ts`) tworzy rozliczenie, potwierdza kwoty i zatwierdza w jednej transakcji — blokada
wycofuje całość, więc nie zostaje żaden `PayrollSettlement`. Wersje zatwierdzone od #42 mają w `snapshotJson` klucz
`inputs` (`employment.from/to` przycięte do miesiąca, `payAffectingAbsenceIds`).
Wykonawca zewnętrzny (B2B) jest zdefiniowany tylko w `src/lib/hr/contractors.ts` (`STAFF_WHERE` zachowuje karty z pustym
`employmentType`); arkusz pokazuje B2B wyłącznie, gdy ma już rozliczenie w miesiącu.

#### Automat 1. dnia miesiąca i zmiana po zatwierdzeniu (2026-11-24, #43)

```
PayrollSettlementVersion.origin   MANUAL (domyślnie) | AUTO_CARRYOVER   (CHECK; objęta triggerem niezmienności)
```

Migracja `20261124180000_payroll_auto_carryover`: kolumna `origin` + DROP/CREATE triggera `PayrollSettlementVersion_immutable`
z pełną listą kolumn. Automat zapisuje rozliczenia, wersje i zdarzenia jako autor `system:payroll-auto` (kolumny autorów
nie mają kluczy obcych; ekrany pokazują „Automat”). Przebieg: `runPayrollAutoCarryover` (`src/lib/payroll/auto-carryover.ts`)
zatwierdza przez `settleEmployeeMonth` tylko osoby z `autoEligible = true` i bez żadnego rozliczenia w miesiącu.

Stan automatu w `AppSetting` (bez zmiany schematu):

```
payroll_auto_carryover_enabled      "true" | "false"   (brak = wyłączony; po wdrożeniu wyłączony)
payroll_auto_carryover_last_month   "YYYY-MM" — miesiąc ostatniego przebiegu albo włączenia (slot zajmowany przed przebiegiem, CAS)
payroll_auto_carryover_last_result  JSON { month, ranAt, approved, attention, errors }
payroll_change_notice_last_day      "YYYY-MM-DD" — dzień ostatniego powiadomienia o zmianach (slot dzienny)
payroll_change_notice_signatures    JSON { months: { "RRRR-MM": { employeeId: sygnatura } } } — każda zmiana powiadamiana raz
```

Harmonogram `src/lib/payroll/auto-carryover-scheduler.ts` (rejestracja w `src/instrumentation.ts`, sprawdzenie co 5 min,
Europe/Warsaw): przebieg należny, gdy automat włączony, jest ≥ 1. dnia 06:00 i `last_month` < bieżący miesiąc; przerwany przebieg nie jest
powtarzany (miesiąc zostaje zajęty), ADMIN dostaje powiadomienie o niedokończonym przebiegu; powiadomienie
o zmianach od 07:00 raz dziennie, za bieżący i poprzedni miesiąc. `PAYROLL_AUTO_CARRYOVER=off` wyłącza harmonogram; poza produkcją działa tylko przy `=on`.
Zmiana po zatwierdzeniu (`src/lib/payroll/pay-inputs.ts`) porównuje tylko wejścia wpływające na wypłatę (nadgodziny: id,
minuty, status; segmenty angażu; daty zatrudnienia; nieobecności zmieniające wypłatę; przy stawce godzinowej zatwierdzone
minuty), nie cały `calendarFingerprint`. „Kwota aktualna” dopisuje `PayrollAuditEvent` `settlement.changesAcknowledged`
(`afterJson`: `versionNumber`, `signature`, `state`, `changesText`) — rozliczenie i wersja nie są zmieniane.
`getMonthlyEmployerCosts` zwraca `estimateSource` (`LAST_APPROVED` | `BASE_RATES` | `null`).

#### Stawka godzinowa i przypomnienie przed wypłatą (2026-11-25, #44)

Bez zmiany schematu. Brutto osoby z angażem `HOURLY_GROSS` = zatwierdzone minuty miesiąca (`approvedWorkedMinutes`,
także soboty i nadgodziny) × stawka / 60, zaokrąglone do grosza w górę od połowy (`src/lib/payroll/hourly.ts`, BigInt);
netto z proporcji netto/brutto ostatniej zatwierdzonej wersji z wcześniejszego miesiąca. Podpowiedź arkusza ma `kind`
`PREVIOUS_MONTH` | `HOURS`; wiersz godzinowy ma pole `hours` (zatwierdzone i czekające minuty, wpisy bez wyjścia,
wyliczenie). Przy `HOURLY_GROSS` w `summarizeSettlement` nie ma blokad `OVERTIME_*`, a minuty nadgodzin do wypłaty
i do odbioru w wersji wynoszą 0; `HOURLY_ENTRIES_PENDING` i `OPEN_TIME_ENTRY` obowiązują. Zdarzenie `settlement.approve`
osoby godzinowej ma w `afterJson` `approvedWorkedMinutes` i `hourlyRateGrosze`.
Zatwierdzanie wpisu czasu pracy: jedna definicja w `src/lib/hr/time-tracking/approve-entry.ts` (status `approved`
+ `approvedById`), używana przez `PATCH /api/hr/time-tracking/[id]/approve` i `POST /api/hr/payroll/sheet/approve-hours`.

```
payroll_pay_reminder_last_month   "YYYY-MM" — miesiąc, za który przypomnienie przed wypłatą już poszło (slot, CAS)
```

Przypomnienie (`src/lib/payroll/pay-reminder.ts`, ten sam harmonogram): dzień = ostatni dzień roboczy miesiąca minus dwa
dni robocze (pon.–pt. bez `getPolishHolidays`), od 07:00, albo pierwsze sprawdzenie później w tym samym miesiącu;
powiadomienie `payroll_reminder` dla aktywnych ADMIN-ów o osobach z arkusza bez obowiązującej wersji; brak takich osób
= brak powiadomienia. **Nie zależy od przełącznika automatu** (tylko od zmiennej `PAYROLL_AUTO_CARRYOVER`). Błąd przed
zapisem powiadomienia zwalnia slot — następne sprawdzenie (po 5 min) próbuje ponownie.

---

### CostContract — Umowy kosztowe (2026-10-01, #25)

```
CostContract 1─* CostContractAmount      (effectiveFrom "YYYY-MM", amountGrosze; append-only + revoke)
CostContract 1─* CostContractSplit       (effectiveFrom "YYYY-MM", jagPercent; append-only + revoke)
CostContract 1─* CostContractAuditEvent  (append-only)
CostContract: counterparty, description, startMonth, endMonth?, isConfidential (domyślnie true)
```

Koszt miesiąca: `src/lib/finance/cost-contracts.ts` (`contractMonthlyCosts`), loader `cost-contracts-data.ts`.
Bez podziału koszt idzie do GLOBAL. Wchodzi jako koszt stały do `buildRealizedCostSummary`, pulpitu netto i progu rentowności.

---

### LeaveRequest — Wnioski urlopowe
```prisma
model LeaveRequest {
  id          String        @id @default(cuid())
  type        LeaveType
  startDate   DateTime
  endDate     DateTime
  days        Int
  status      LeaveStatus   @default(PENDING)
  note        String?
  reviewNote  String?

  employeeId  String
  employee    Employee      @relation(fields: [employeeId], references: [id])
  reviewedById String?
  // reviewedBy → User (admin/manager)

  createdAt   DateTime      @default(now())
  updatedAt   DateTime      @updatedAt
}

enum LeaveType {
  VACATION      // Urlop wypoczynkowy
  SICK          // Chorobowe L4
  CARE          // Opieka
  OTHER         // Inne
}

enum LeaveStatus {
  PENDING
  APPROVED
  REJECTED
}
```

---

### LeaveBalance — Saldo urlopowe
```prisma
model LeaveBalance {
  id          String    @id @default(cuid())
  year        Int
  type        LeaveType
  total       Int       // dni przyznane
  used        Int       @default(0)
  remaining   Int       // computed: total - used

  employeeId  String
  employee    Employee  @relation(fields: [employeeId], references: [id])

  @@unique([employeeId, year, type])
}
```

---

### WorkTimeRecord — Ewidencja czasu pracy
```prisma
model WorkTimeRecord {
  id            String    @id @default(cuid())
  date          DateTime
  regularHours  Decimal   @default(0)
  overtimeHours Decimal   @default(0)  // soboty auto + manualne
  isSaturday    Boolean   @default(false)
  note          String?

  employeeId    String
  employee      Employee  @relation(fields: [employeeId], references: [id])

  createdAt     DateTime  @default(now())

  @@unique([employeeId, date])
}
```

---

### PaymentReminder — Przypomnienia o płatnościach
```prisma
model PaymentReminder {
  id           String    @id @default(cuid())
  name         String    // np. "Czynsz Jagiellońska"
  amount       Decimal?
  dueDay       Int       // dzień miesiąca (1–31)
  recurring    Boolean   @default(true)
  isActive     Boolean   @default(true)
  note         String?

  costCenterId String?
  costCenter   CostCenter? @relation(fields: [costCenterId], references: [id])

  createdAt    DateTime  @default(now())
}
```

---

## Dane startowe (seed)

Przy pierwszym uruchomieniu `prisma db seed` wgrywa:

1. **CostCenter:** JAG, PUL, GLOBAL
2. **AccountCategory + SubCategory:** pełna struktura kont z `spec.md`
3. **User:** konto Admin (Prezes) z tymczasowym hasłem

---

## Kluczowe zapytania (przykłady)

### Plan vs Wykonanie per lokal, miesiąc
```sql
SELECT sc.name, b.amount as budget, a.amount as actual
FROM SubCategory sc
LEFT JOIN BudgetEntry b ON b.subCategoryId = sc.id
  AND b.costCenterId = 'JAG' AND b.year = 2026 AND b.month = 3
LEFT JOIN ActualEntry a ON a.subCategoryId = sc.id
  AND a.costCenterId = 'JAG' AND a.year = 2026 AND a.month = 3
```

### Break-even per lokal (miesięczny)
```
Break-even = suma kosztów (BudgetEntry) dla danego costCenter
             podzielona przez marżę (do konfiguracji przez admina)
```

### Nadgodziny miesięczne pracownika
```sql
SELECT SUM(overtimeHours) FROM WorkTimeRecord
WHERE employeeId = ? AND month(date) = ? AND year(date) = ?
```
