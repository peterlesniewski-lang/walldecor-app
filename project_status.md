# Project Status — WallDecor App

## Finanse: „Płatność nieustalona” mimo terminu płatności — 30.12.2026 (PR #84, commit `3d6698d`, wdrożone na produkcję 30.12.2026 23:58)

KSeF ma tylko znaczniki „zapłacono”, nie ma znacznika „niezapłacona”. Synchronizacja zapisywała więc `UNKNOWN` każdej fakturze bez znacznika, także z terminem płatności.

[x] `src/lib/finance/ksef-payment-status.ts` — `ksefPaymentState` (znacznik z XML → termin = `UNPAID` → w pozostałych przypadkach `UNKNOWN`) i `resolveUnknownKsefPayment` (zmienia tylko zapisane `UNKNOWN`). Używają go synchronizacja, `GET …/invoices/[id]/content` i `POST …/backfill-details`.
[x] Faktury już zapisane jako `UNKNOWN` poprawia pierwsza synchronizacja po wdrożeniu, z XML zapisanego w bazie; bez migracji. Dotyczy dokumentów od daty `ksef_sync_from`, poza prowadzonymi w szkicu importu.
[x] Uzgadnianie szkiców importu bez zmian: brak znacznika w KSeF nie tworzy konfliktu ze szkicem oznaczonym jako zapłacony.
[x] `ksef-sync.test.ts`: stały zegar; 11 błędów zależnych od daty zniknęło, wyjątek w `build-image.yml` można usunąć.

[x] Decyzja właściciela (30.12.2026): faktura bez terminu i bez znacznika zostaje „nieustalona” także po doczytaniu XML (podgląd, uzupełnianie cache). Usunięte zamykanie jako zapłacona (`closesWithoutDueDate`, licznik `markedPaid`); płatności kartą i gotówką bez znacznika potwierdza się ręcznie. Faktury zamknięte tak wcześniej zostają bez zmian.

## Finanse: rozliczenia dostawców, etap 2 — 30.12.2026 (PR #83, commit `5492388`, wdrożone na produkcję 30.12.2026 21:12)

Etap 2 kart dostawców: rozliczenia z kwotami, jak w Subiekcie GT. Właściciel rozlicza głównie w aplikacji, Subiekt uzupełnia na koniec okresu.

[x] Migracja `20261230200000_invoice_settlements`: tabela `InvoiceSettlement`, `KsefInvoice.settledAmount`; płatności zapisane 29–30.12 w `paidFromAccountId` przeniesione do rozliczeń. Sprawdzona na pustej bazie i na bazie z płatnościami zapisanymi po staremu.
[x] `src/lib/finance/invoice-settlements.ts` — `recordPayment` (część lub całość, bez nadpłaty), `settleInFull` („Zapłacona” płaci kwotę pozostałą), `recordOffset` (korekta na poczet faktury tego samego dostawcy i waluty), `undoSettlement`, `undoAllSettlements`.
[x] `src/lib/finance/invoice-open-amount.ts` — `openAmount`, `settledPaymentStatus`, `hasUnknownPaidPart`, `proportionalAmount`, `closesWithoutDueDate`.
[x] Sumy „do zapłaty” (pulpit, skrzynka, `/finance`, karty dostawców) liczą kwotę pozostałą; „do wyjaśnienia” to już tylko dokumenty bez zapisanej kwoty.
[x] `POST /api/finance/ksef/invoices/[id]/settlements`, `DELETE /api/finance/ksef/settlements/[id]`; `PATCH …/payment` i `POST …/bulk-payment` przez serwis rozliczeń.
[x] Karta dostawcy: zaznaczanie faktur z paskiem przelewu (tytuł, kwota, „Zaznacz zaległe”), kolumna „Pozostało”, panel „Rozlicz” (płatność częściowa, rozliczenie korektą, zwrot od dostawcy), historia rozliczeń z „Cofnij” i „Otwórz ponownie”.
[x] Skrzynka KSeF: „Pozostało …” przy fakturze częściowo zapłaconej, pasek pokazuje „Pozostało do przelewu”.
[x] Korekta (kwota ujemna) bez terminu płatności nie jest już zamykana automatycznie przy odczycie XML — czeka na rozliczenie i od razu pomniejsza saldo dostawcy.

Testy: `ksef-payment-balance.test.ts` 60 (prawdziwy SQLite, 37 nowych), `invoice-open-amount.test.ts` 34, `supplier-ledger.test.ts` 43, `supplier-views.test.tsx` 55, `ksef-inbox-view.test.tsx` +2. Sprawdzone w przeglądarce na próbnej bazie: płatność częściowa, korekta na poczet faktury, cofnięcie, pasek przelewu, pulpit i skrzynka.

Otwarte: dokument dodany z pliku nadal rozlicza się tylko w szkicu importu; nadpłata nie jest obsługiwana; korekty zamknięte automatycznie przed tą zmianą trzeba otworzyć ręcznie („Otwórz ponownie” w historii albo „Cofnij płatność” w skrzynce); uzgodnienie z Subiektem porównuje tylko „zapłacona / niezapłacona”, bez kwot częściowych.

## Finanse: karty dostawców, etap 1 (podgląd) — 30.12.2026 (PR #82, commit `86f835e`, wdrożone na produkcję 30.12.2026 19:09)

Właściciel chce rozrachunków po kontrahencie jak w Subiekcie GT: dokumenty jednego dostawcy, historia rozliczeń, rozliczenie korekty na poczet faktury w całości lub części. Ustalenia (30.12.2026): rozlicza głównie w aplikacji, Subiekt uzupełnia na koniec miesiąca lub kwartału; dostawcy z UE mają unijny NIP, więc grupowanie po NIP wystarcza. Etap 1 to sam podgląd, bez zmiany liczenia pieniędzy i bez zmiany schematu.

[x] `src/lib/finance/supplier-ledger.ts` — `supplierKeyOf` (cyfry NIP jak w regułach dostawców; bez NIP nazwa), `summarizeSuppliers`, `buildSupplierLedger`, `supplierCardHref`, `supplierInboxSearch`. Kwoty według `isOwedInvoice` i `isActiveInvoiceMoneyRow`, czyli jak w skrzynce i na pulpicie.
[x] `/finance/suppliers` — lista dostawców: do zapłaty, po terminie, ostatnia płatność, wyszukiwanie po nazwie lub NIP, „Tylko z saldem do zapłaty”. Pozycja „Dostawcy” w menu (ADMIN).
[x] `/finance/suppliers/[key]` — karta: do zapłaty, po terminie, zapłacono w roku; dokumenty do zapłaty według terminu; historia płatności z kontem; wszystkie dokumenty (ignorowane, anulowane i w trakcie importu wyszarzone).
[x] Skrzynka KSeF: nazwa dostawcy w wierszu prowadzi do karty; strona czyta `?search=` z adresu (`parseKsefSearch`, `ksefSearchWhere` wspólne z API listy), więc „Zapłać w skrzynce KSeF” z karty otwiera niezapłacone faktury tego dostawcy.

Testy: `supplier-ledger.test.ts` (35), `supplier-views.test.tsx` (21), `ksef-inbox-search.test.ts` (8), `ksef-inbox-view.test.tsx` (+3), `responsive-navigation.test.tsx` (25 pozycji menu). Finanse, kasa, rachunki i nawigacja: 88 plików, 1174 PASS. Sprawdzone w przeglądarce na próbnej bazie: lista, karta, dostawca z UE zapisany dwoma zapisami NIP jako jeden, przejście do skrzynki z filtrem.

Etap 2 (niezaczęty, do decyzji): zapisy rozliczeń z kwotami — płatność częściowa, korekta na poczet faktury, kwota pozostała przy dokumencie; wymaga nowej tabeli i przejścia wszystkich sum „do zapłaty” z pełnej kwoty na pozostałą.

## Pulpit: saldo z banku jako punkt odniesienia — 30.12.2026 (PR #82, commit `86f835e`, wdrożone na produkcję 30.12.2026 19:09)

Aplikacja nie zna wpływów na rachunki: saldo to liczba wpisywana ręcznie z banku. Decyzja właściciela (30.12.2026): ta liczba jest punktem odniesienia, a aplikacja pokazuje, z kiedy jest i ile od niej odjęła. Import wyciągów i połączenie z bankiem odłożone („wystarczy”).

[x] `src/lib/cash/bank-balance-reference.ts` — `summarizeBankBalanceReference`, `loadBankBalanceReferences`, `freshBankBalanceReference`, próg `BANK_BALANCE_STALE_AFTER_DAYS = 3` (dni kalendarzowe Europe/Warsaw). Punkt odniesienia = ostatni wpis `CashBalanceHistory` z `reason = null`; „zapłacono od tego czasu” = późniejsze wpisy `INVOICE_PAYMENT` / `INVOICE_PAYMENT_REVERSAL` (cofnięta płatność znosi zapłaconą).
[x] `PATCH /api/cash/accounts/[id]` zapisuje wpis historii także wtedy, gdy wpisane saldo równa się obecnemu — to potwierdzenie salda z banku na teraz.
[x] Pulpit (`cash-flow-row.tsx`, `bank-reference-note.tsx`): na złożonej karcie i pod każdym rachunkiem „Saldo z banku: 30.12, 12:40” oraz „Od tego czasu zapłacono 3 faktury: −4 145,90 PLN”; po ponad 3 dniach ostrzeżenie „Saldo z banku sprzed N dni. Wpisz aktualne.”; rachunek bez wpisu: „Saldo nie było jeszcze wpisane z banku.” Enter w polu salda zapisuje je także bez zmiany. Dotyczy tylko rachunków bankowych; rachunki gotówkowe (kasa salonu, depozyty) prowadzi księga kasy i nie mają tej noty.
[x] Bez zmiany schematu i bez migracji.

Testy: `__tests__/unit/cash/bank-balance-reference.test.ts` (20, w tym loader na prawdziwym SQLite), `dashboard-cash-snapshot.test.tsx` (+12), `legacy-account-guard.test.ts` (+1), `actual-dashboard-data.test.ts` (+2). Finanse, kasa i rachunki: 80 plików, 1084 PASS (przed zawężeniem do rachunków bankowych; po nim powtórzone 10 plików pulpitu i rachunków, 104 PASS). Sprawdzone w przeglądarce na próbnej bazie: nota dla rachunku bez wpisu i sprzed 6 dni, wpisanie salda, potwierdzenie Enterem, płatność faktury i licznik po powrocie na pulpit.

Otwarte: saldo wpisane z banku, zanim bank zaksięguje przelew oznaczony już w aplikacji, zgubi to odjęcie (wpisywać po zaksięgowaniu). Karty dostawców i rozrachunki (rozliczenia częściowe, korekta na poczet faktury) — tylko wycena, bez decyzji.

## Skrzynka KSeF: numer KSeF w tytule przelewu (wymóg od 1.01.2027) i porządki w płatnościach — 29.12.2026 (PR #80, commit `5fdaed8`, wdrożone na produkcję 30.12.2026 12:38)

Od 1 stycznia 2027 r. (art. 108g ustawy o VAT; split payment: art. 108a ust. 3) w tytule przelewu za fakturę z KSeF trzeba podać numer KSeF faktury albo identyfikator zbiorczy nadany przez KSeF. Liczy się data płatności, nie data faktury. Reguły tytułu w jednym miejscu: `src/lib/finance/ksef-transfer-title.ts`.

```
[x] Pasek zaznaczonych faktur: „Tytuł przelewu” składa się z numerów KSeF (dokument spoza KSeF — zwykły numer faktury), z licznikiem 140 znaków
[x] Ostrzeżenia w pasku: więcej niż trzy numery KSeF nie mieści się w tytule; faktury kilku dostawców w jednym zaznaczeniu; wskazówka dla split payment
[x] „Identyfikator zbiorczy dla N faktur” — POST /api/finance/ksef/collective-identifier (ADMIN) woła KSeF `POST /collective-identifiers` (co najmniej 2 faktury jednego sprzedawcy) i podmienia tytuł; identyfikator trafia do `CostAuditLog` (`payment.collective-identifier`) każdej faktury
[x] Wiersz faktury z KSeF: przycisk „Kopiuj nr KSeF”
[x] „Ignoruj”: faktura zostaje na liście wyszarzona, bez podświetlenia terminu, z akcją „Przywróć” (wraca jako „Zmapowana”, gdy miała klasyfikację, inaczej „Nowa”)
[x] Reguła dostawcy: zapis klasyfikacji jednej faktury NIE zmienia istniejącej reguły (wyjątek, `ruleMatchStatus = 'EXCEPTION'`); regułę zmienia tylko przycisk „Zmień regułę dostawcy” (`updateSupplierRule: true`). Dostawca bez reguły nadal dostaje ją przy pierwszej klasyfikacji
[x] Płatności „częściowo zapłacona” / „nieustalona”: nowy filtr „Do wyjaśnienia” (`?paymentStatus=UNCERTAIN`), jaśniejszy opis na pulpicie, w /finance i w skrzynce z linkiem do listy, w wierszu przyciski „Zapłacona” i „Niezapłacona”
[x] Faktura „Ignorowana” nie liczy się do niezapłaconych, terminów płatności ani zobowiązań na pulpicie (decyzja właściciela 29.12.2026, zmienia decyzję z 30.11.2026); reguła `isOwedInvoice` + `SUPPLIER_LIABILITY_WHERE`
[x] Płatność z konta: wybór „Płatność z konta” w skrzynce (domyślnie pierwszy rachunek bankowy PLN, albo „Nie pomniejszaj salda”); „Zapłacona” i „Oznacz jako zapłacone” pomniejszają saldo rachunku, „Cofnij płatność” zwraca kwotę na ten sam rachunek; historia salda zapisuje powód i fakturę (`src/lib/finance/invoice-payment-account.ts`, migracja `20261229120000_invoice_payment_account`)
[x] Pulpit: nazwę rachunku zmienia się kliknięciem w nazwę (Enter zapisuje, Escape anuluje)
```

Saldo zostaje bez zmian (z komunikatem) dla faktury częściowo zapłaconej i dla faktury w walucie innej niż rachunek bez przeliczenia na PLN. Statusy płatności nadawane automatycznie nie ruszają sald. Dokument dodany z pliku nie przechodzi przez te przyciski, więc jego płatność nie zmienia salda.

Testy: jednostkowe skrzynki KSeF i finansów PASS (nowe: tytuł przelewu 20, wyjątek od reguły 9, trasa identyfikatora zbiorczego 15, PATCH faktury +11, widok skrzynki +11, pasek zaznaczenia +6). Pełna bramka: 5146 PASS, 9 FAIL — wszystkie w `document-processor.test.ts` i `integration/display/files.test.ts`, bo na Macu nie ma Popplera (`pdfinfo`, `pdftoppm`); nie dotyczą tej zmiany. Sprawdzone w przeglądarce na próbnej bazie: tytuł z numerami KSeF, ostrzeżenia, wyszarzenie i przywrócenie, wyjątek od reguły i jawna zmiana reguły, filtr „Do wyjaśnienia”.

Nie sprawdzono: wywołania `POST /collective-identifiers` na prawdziwym KSeF (zbudowane według specyfikacji API 2.11.1, testy na atrapie). Pierwsze użycie na produkcji trzeba obejrzeć; gdy KSeF odmówi, aplikacja pokazuje powód i zostawia w tytule numery KSeF. Nie uruchomiono `next build`.

Otwarte: dokument dodany z pliku nadal zmienia status płatności tylko przez szkic (cofnij zatwierdzenie → popraw → zatwierdź) i nie zmienia salda rachunku; historia salda (`GET /api/cash/accounts/[id]/history`) nie ma jeszcze ekranu.

## HR: „Moje godziny” dla umowy zlecenie (etap 2 z 4) — 09.12.2026 (PR #78, commit `2964cf3`, wdrożone na produkcję 11.12.2026 18:15)

Decyzja właściciela: osoba na umowie zlecenie sama wpisuje przepracowane godziny, właściciel je zatwierdza, do wypłaty liczą się tylko zatwierdzone. Zmienia D16 z planu 24.11.2026 (ADMIN nadal może wpisać i poprawić godziny sam, także z wyprzedzeniem). Reguły w jednym miejscu: `src/lib/hr/own-hours.ts`.

```
[x] Ekran „Moje godziny” (`/hr/time-tracking` dla EMPLOYEE na UZ): miesiąc dzień po dniu, od–do i przerwa, sumy zatwierdzone / czekające / odrzucone, działa na telefonie (`src/components/hr/time-tracking/own-hours-sheet.tsx`)
[x] GET /api/hr/time-tracking/my-hours — miesiąc zalogowanej osoby na UZ (403 dla pozostałych)
[x] POST /api/hr/time-tracking/batch — tryb własnych godzin dla EMPLOYEE na UZ: tylko własna karta, dni od 1. dnia poprzedniego miesiąca do dzisiaj, nowy i poprawiony wpis ma status „czeka”, zatwierdzony wpis jest zablokowany
[x] DELETE /api/hr/time-tracking/[id] — osoba na UZ usuwa własny niezatwierdzony wpis z dozwolonego okresu
[x] Zatwierdzanie zbiorcze (bulk-approve) zapisuje, kto zatwierdził (`approvedById`)
[x] Menu HR osoby na UZ: „Moje godziny” zamiast „Dashboard”, bez linku „Rejestracja” (zegar)
[x] Powiadomienie dla właściciela (każdy aktywny ADMIN): „Godziny do zatwierdzenia: Imię Nazwisko” z linkiem do miesiąca tej osoby w Czasie pracy; jedno nieprzeczytane na osobę i miesiąc (`src/lib/hr/own-hours-notification.ts`)
[x] Powiązanie konta z kartą pracownika w jednym miejscu (`src/lib/hr/account-link.ts`): pulpit „Czas pracy”, zegar (clock-in, clock-out, current, przerwy, /hr/time-tracking/clock) i powiadomienia o decyzji urlopowej znajdują kartę/konto przez `User.employeeId`
[x] Zegar po odbiciu wyjścia wraca do stanu „Offline” (wcześniej do odświeżenia pokazywał „Pracujesz”)
[x] Słownik („Moje godziny” w CONTEXT.md), reguła w CLAUDE.md, adnotacja przy D16
```

**Naprawione przy okazji (polecenie właściciela 09.12.2026):** pulpit „Czas pracy” pracownika, zegar i powiadomienia o zatwierdzeniu/odrzuceniu urlopu szukały karty lub konta przez `Employee.userId`, którego żadne miejsce w aplikacji nie ustawia — konto założone w Ustawienia → Użytkownicy widziało „konto nie jest powiązane z kartą pracownika”, a pracownik nie dostawał powiadomienia o decyzji urlopowej. Teraz rozstrzyga `User.employeeId`, a `Employee.userId` zostaje tylko jako zapasowe dla dawnych powiązań. **Skutek po wdrożeniu:** pracownicy na UoP zobaczą działający zegar (Clock In / Clock Out) i zaczną dostawać powiadomienia o urlopach.

Decyzje podjęte przy budowie (do potwierdzenia przez właściciela): osoba na UZ nie widzi zegara; może wpisać godziny także w niedzielę i święto (rozstrzyga zatwierdzający); nie może wpisywać dni przyszłych.

Testy: HR jednostkowe i integracyjne 1435 PASS (nowe: reguły 49, zapis własnych godzin 50, usuwanie 31, miesiąc 41, zatwierdzanie zbiorcze 16, menu 5, powiadomienie 17, powiązanie konta z kartą 8 + 5 w testach zegara i urlopów). Playwright: nowy `e2e/hr-own-hours.spec.ts` 8 PASS (wpisanie → jedno powiadomienie właściciela i jego link → zatwierdzenie z zapisem zatwierdzającego → blokada na ekranie i w API → poprawka odrzuconego dnia i usunięcie → odmowa starych dat → zegar pracownika na UoP z kontem powiązanym tylko przez `User.employeeId` → odmowa własnych godzin dla UoP) oraz `hr-mandate-overtime`, `hr-time-tracking`, `hr-payroll-hourly` PASS. Typecheck i lint zmienionych plików czyste. Nie uruchomiono `next build` lokalnie ani pełnego Vitest poza HR.

Nie zrobiono: zatwierdzanie zbiorcze nadal zatwierdza też wpis bez godziny wyjścia (zachowanie sprzed zmiany); osoba na UZ nie dostaje powiadomienia o odrzuceniu dnia (widzi to na ekranie „Moje godziny”).

## HR: umowa zlecenie bez nadgodzin (etap 1 z 4) — 09.12.2026 (PR #77, commit `62ac680`, wdrożone na produkcję 09.12.2026 15:42)

Decyzja właściciela: osoba na umowie zlecenie (`UZ`) ma sztywną stawkę za godzinę — bez nadgodzin, bez soboty ×2, bez działu Nadgodziny na koncie. Regułę wyznacza rodzaj umowy, w jednym miejscu: `src/lib/hr/overtime-eligibility.ts` (`tracksOvertime`, `overtimeMinutesFor`, `OVERTIME_ELIGIBLE_WHERE`). Karta bez rodzaju umowy zachowuje nadgodziny.

```
[x] Zapis czasu pracy: odbicie wyjścia, siatka tygodniowa/miesięczna (batch) i „Wypełnij dni robocze” zapisują osobie na UZ 0 nadgodzin, także w sobotę
[x] Konto osoby na UZ: brak linku „Nadgodziny” w menu HR, brak kafelka nadgodzin na pulpicie Czasu pracy, na /hr/time-tracking/overtime komunikat zamiast formularza
[x] API: POST /api/hr/overtime-requests i zatwierdzenie wniosku osoby na UZ → 409 „Osoba na umowie zlecenie nie ma nadgodzin.” (odrzucenie starego wniosku nadal działa)
[x] Siatka tygodniowa kierownika: wiersz osoby na UZ bez etykiety „Nadg. 2×” i bez pomarańczowej soboty
[x] Raporty: raport i CSV nadgodzin bez osób na UZ; obecność i karta czasu pokazują „—” (API: 0 + `tracksOvertime: false`); PDF miesięczny liczy osobie na UZ wszystkie godziny jako zwykłe
[x] Słownik: „Zleceniobiorca” w CONTEXT.md; reguła w CLAUDE.md (Reguły HR)
```

Dawne `TimeEntry.overtimeMinutes` osób na UZ zostają w bazie bez migracji (zmiana ruszyłaby odcisk kalendarza zatwierdzonych rozliczeń) — odczyty je zerują. Rozliczenia (`src/lib/payroll/**`) bez zmian: przy stawce godzinowej nadgodziny były już pomijane (D15).

Testy: HR i wspólne 1236 PASS (w tym nowe: reguła 12, flaga listy płac 4, odbicie wyjścia 3, batch/fill 6, raporty 48, ekrany i wnioski ok. 30); dwa testy `payroll-hourly-flow` zmienione na nową regułę (sobota osoby na UZ ma 0 nadgodzin i nie tworzy linii nadgodzin). Cały Vitest: 4762 PASS, 21 FAIL poza HR — brak paczek `@anthropic-ai/sdk`, `jsqr`, `tsx` i Popplera w tym środowisku oraz znane `ksef-sync` (11). Typecheck: zero błędów w zmienionych plikach `src/`. Lint zmienionych plików czysty. Nie sprawdzono w przeglądarce ani `next build`.

Lista płac: nowa flaga `MANDATE_WITHOUT_HOURLY_RATE` („umowa zlecenie bez stawki godzinowej — zmień podstawę na stawkę godzinową”) dla karty UZ z miesięcznym angażem; taki wiersz nie jest zatwierdzany automatycznie. Właściciel potwierdził 09.12.2026, że wszyscy na UZ mają stawkę godzinową, więc flaga nie powinna się dziś pojawić.

Finanse bez zmian: wynik i koszt per salon biorą Koszt pracodawcy z zatwierdzonego rozliczenia (`getMonthlyEmployerCosts`), nie z nadgodzin. Do rozważenia: szacunek kosztu osoby na UZ przed zatwierdzeniem to koszt z ostatniego zatwierdzonego miesiąca, nie godziny × stawka; bez wcześniejszego miesiąca kosztu nie ma wcale (`HOURLY_BASE`).

Nie zrobiono: widoki grafiku nadal mają typ zmiany „Nadgodziny” dla każdego.

**Następne etapy (ustalone z właścicielem 09.12.2026):**
2. ~~„Moje godziny”~~ — zrobione, patrz wpis wyżej.
3. Płatne dni wolne na UZ: osobny typ nieobecności z pulą na osobę (domyślnie 0).
4. Zestawienie miesięczne dla kadrowej — same fakty z kalendarza, bez kwot i stawek (kadrowa sama nalicza i odsyła wynagrodzenia): UoP — przepracowane soboty, urlopy z datami, L4 informacyjnie (kadrowa i tak sprawdza w ZUS); UZ — suma zatwierdzonych godzin i płatne dni wolne. Do tego wniosek urlopowy generowany przez system (PDF) dla każdego zatwierdzonego urlopu.

## „Wynik teraz”: okresy i paski bez kwot — 08.12.2026 (#75, produkcja)

- `/finance` ma widoki Miesiąc / 3 miesiące / 6 miesięcy (liczone wstecz od bieżącego) / Rok (od stycznia), parametr `?period=`.
- Admin: miesiąc bez zmian; dłuższe okresy pokazują sumy, pasek progu i procenty poszczególnych miesięcy.
- Kierownik i pracownik: tylko paski Firma, JAG, PUL w procentach, bez kwot, YTD i GLOBAL (`company-progress-view.tsx`). Serwer wysyła same procenty i liczy w nich też koszty poufne.
- Cel bieżącego miesiąca dla nie-adminów: większa z liczb — koszty zaksięgowane albo średnia z 3 poprzednich miesięcy (`src/lib/finance/health-periods.ts`). Dlatego ich procent może być niższy niż u admina. Tempo: dni robocze pon.–sob. bez świąt.
- Niezatwierdzone faktury z poprzednich miesięcy zaniżają średnią (pasek zbyt optymistyczny).
- Moduł Break-even bez zmian (brak zdefiniowanych kosztów stałych na produkcji).

## Zasady obsługi klienta i szkolenie nowej osoby — 08.12.2026 (#71, produkcja)

```
[x] Migracja 20261208090000_knowledge_rules_training: wyłącznie nowe tabele (zasady z historią, dostawcy, wersje artykułów, quizy, pytania, propozycje, podejścia, plan szkolenia, postęp, oceny, cele, informacje o zmianie zasady)
[x] /knowledge: nowa kategoria „Obsługa klienta” (widoczność PUBLIC) i zakładki Artykuły / Zasady / Dostawcy / Pytania; istniejące artykuły i procedury bez zmian
[x] /knowledge/rules: zasada = temat, treść, opcjonalna wartość z jednostką, źródło, powiązane procedury, historia zmian z autorem i datą (edycja ADMIN i MANAGER)
[x] /knowledge/suppliers: 36 dostawców z arkusza, pola edytowalne przez każdego, kto widzi bazę wiedzy
[x] Jednorazowy import (przycisk na /knowledge/rules, ADMIN): 30 typów spraw jako procedury z szablonem odpowiedzi do skopiowania, 236 zasad, 12 quizów, 256 pytań, plan 30 dni (98 kroków). Ponowny import nie nadpisuje zmian zrobionych w aplikacji
[x] /knowledge/questions (ADMIN zatwierdza, MANAGER podgląd): lista „do sprawdzenia”; przy imporcie aktywne są tylko pytania liczbowe z zatwierdzonych zasad, pozostałe 191 czeka na zatwierdzenie
[x] Zmiana wartości zasady zmienia poprawną odpowiedź pytania liczbowego; pytanie opisowe schodzi z quizów na listę „do sprawdzenia” (to samo po zmianie kroku procedury)
[x] Propozycja nowej treści pytania z Claude API (src/lib/knowledge/proposals.ts, ANTHROPIC_API_KEY, opcjonalnie KNOWLEDGE_AI_MODEL); bez klucza pytanie trafia na listę bez propozycji; do quizu wchodzi tylko po zatwierdzeniu przez człowieka
[x] /training: plan 6 tygodni dzień po dniu, odhaczanie kroków, postęp, odnośniki do Biblioteki wzorników, quizy Q1–Q7 (80%, 2 próby dziennie), cztery sprawdziany zasad obsługi w tygodniach 3–6 (10 pytań, 80%), quiz końcowy 40 pytań (85%) z historią podejść
[x] Widok opiekuna (ADMIN, MANAGER): postęp, wyniki, ocena 10 odpowiedzi mailowych i 3 ofert, formularz symulacji (8 punktów, zalicza 7, dwa obowiązkowe), cele po 30, 40, 60 i 90 dniach, status gotowości
[x] „Etapy zrobione przed aplikacją”: opiekun odhacza zakres dni albo pojedynczy krok z datą faktyczną i adnotacją „poza aplikacją”; quizy z tych dni zostają do zrobienia w aplikacji bez blokowania planu albo opiekun wpisuje zaliczenie z wynikiem; quiz końcowy i symulacja zaliczają się wyłącznie w aplikacji
[x] Po zmianie zasady osoba, która zaliczyła temat, widzi informację o zmianie i jedno pytanie kontrolne
[x] Menu: pozycja „Szkolenie” w sekcji Wiedza
```

Testy: nowe 111 PASS (dane importu 16, plan i quizy 42, integracja na prawdziwym pliku SQLite 53); cały Vitest 4655 PASS, 15 FAIL — `ksef-sync.test.ts` (11) i `document-processor.test.ts` (4, brak Popplera na Macu), oba padają tak samo na czystym `main` 67e5a12. Typecheck PASS, `next build --webpack` PASS, lint zmienionych plików czysty. W przeglądarce na testowej bazie: logowanie EMPLOYEE → plan → Q1 (niezaliczony, potem zaliczony) → quiz końcowy zaliczony; EMPLOYEE dostaje 404 na artykule MANAGER i na liście pytań; zmiana wartości zasady 1200 → 1440; odhaczanie wstecz, symulacja, ocena odpowiedzi. Dni 2–28 w tym przejściu odhaczył opiekun; mechanikę wszystkich quizów sprawdza test integracyjny. Propozycji z Claude API nie wywołano na żywo (brak potwierdzonego klucza) — test używa podstawionego wywołania.

Zastane, poza zakresem: model `ContentVisibilityGrant` jest w `schema.prisma`, ale nie ma go w migracjach SQL — na świeżej bazie z samych migracji `/knowledge` zwraca 500 dla EMPLOYEE. Do sprawdzenia na produkcji i osobnej migracji.

**Następna sesja:** odbiór PR #71 i zgoda właściciela na wdrożenie; na produkcji migracja, import przyciskiem, zatwierdzenie pytań, zapisanie osoby na plan i odhaczenie etapów już zrobionych; klucz `ANTHROPIC_API_KEY` w Coolify, jeśli propozycje mają działać.

## Karta HR przy tworzeniu i edycji konta — 08.12.2026 (#74, produkcja)

- W Ustawieniach → Użytkownicy i dostęp administrator wybiera nową kartę, istniejącą kartę lub konto bez HR. Przy istniejącym koncie użyj „Przypisz pracownika” lub „Zmień pracownika”. Odłączenie zachowuje kartę i historię. Instalator musi mieć kartę.
- Nowa karta wymaga imienia, nazwiska, stanowiska, salonu i daty rozpoczęcia. E-mail pochodzi z konta. Data domyślna to dzisiaj w Warszawie. Karta jest aktywna od razu. Adres pasujący do karty w HR blokuje duplikat, także przy karcie nieaktywnej. Powiązanie wymaga wyboru administratora.
- Zapis jest transakcyjny. Sprawdzono lokalnie oba salony, zmianę przypisania, wycofanie zapisu po konflikcie i formularz mobilny. Na produkcji otwarto oba formularze bez zmiany kont. Wymagane CI przeszło, osobny zestaw KSeF nadal ma 11 znanych błędów.

## Przypisanie kont i kasa kierowników — 08.12.2026 (#72, produkcja)

- Administrator przypisuje lub zmienia aktywną kartę HR w Ustawieniach → Użytkownicy i dostęp. Kolumna Salon pokazuje przypisanie z centrum kosztów. Przy zmianie salonu tej samej osoby edytuj jej kartę HR.
- Kierownik obsługuje kasę swojego salonu na zasadach pracownika. Serwer sprawdza aktualne przypisanie przy każdym żądaniu.
- Przeszło 119 testów kont, kasy i powiązanych funkcji oraz próba zmiany Puławska → Jagiellońska w dwóch lokalnych sesjach. Pierwsze CI zatrzymał test zgody montażowej. Wszystkie 26 testów formularza przeszło lokalnie, a ponowne CI na tym samym kodzie zakończyło się pomyślnie. Na produkcji sprawdzono formularz administratora.

## Kontakty architektów i dodawanie wzorników — 08.12.2026 (#69, #70, produkcja)

- „Biuro archi” podpowiada kontakty z historii wybranego salonu, także z archiwum. Opcjonalna nazwa biura jest częścią wpisu i obu potwierdzeń.
- Pracownik i kierownik mogą zakładać wspólne karty oraz dodawać egzemplarze w swoim salonie. Nowe sztuki wymagają potwierdzenia przez kierownika lub administratora.
- W dniu wdrożenia oba salony prowadziły wpisy ręczne. W spisie było 1011 kart do sprawdzenia i zero potwierdzonych sztuk. Puławska miała trzy pozycje u klientów. Z IdoSell powiązano 318 kart.
- Przeszło 35 testów Biblioteki i wypożyczeń. Zapisy sprawdzono lokalnie na kontach pracownika i administratora. Na produkcji sprawdzono oba formularze administratora.

## Wypożyczenia dla biur archi — 05.12.2026 (#68, produkcja)

- W formularzu wydania wybór „Biuro archi” ustawia 0 zł. Pozostałe formy wymagają dodatniej kaucji. Po zwrocie ostatniego wzornika wpis bez kaucji trafia do archiwum.
- Przeszły 34 testy wypożyczeń i Biblioteki oraz wymagane testy Linux. W lokalnym Chromium sprawdzono wydanie, oba wydruki A4 i zamknięcie wpisu na testowej bazie. Produkcja odpowiada poprawnie i wymaga logowania. Bez zmian schematu.

## Zbiorcze powiązania Biblioteki — 04.12.2026 (#67, produkcja)

- Partia z 16:40 CET sprawdziła 318 kandydatów. Przypięto 317 kart i pobrano 12 858 pozycji produktowych oraz 36 506 sugestii tagów do oceny. Zero błędów odczytu. Wraz z wcześniejszą Arte Lanai powiązanych jest 318 z 1011 kart. Przykładowa kontrola Arte Alaya potwierdziła 34 produkty i 90 sugestii.
- [Kolejka ręczna](https://app.walldecor.pl/biblioteka?links=review) zawiera 693 pozycje. Sprawdzono wszystkie powody w panelu. Brak dokładnego wydania bez numeru dotyczy 504 kart, niezgodny lub niepotwierdzony numer 102, brak marki 60, współdzielony numer 15, uwagi importowe 8, kilka pasujących węzłów 3. Cristiana Masi Aura (#975 w sklepie) nie miała produktów potwierdzających markę.
- Pełny odczyt od 11.12.2026 po 15:35 CET sprawdzi widoczność publiczną. Przy dużej liczbie produktów może potrwać wiele godzin. Dopasowanie nie zmienia sklepu, stanów salonów ani wcześniejszych decyzji. Instrukcja w docs/library-shop.md.
- Przeszły wymagane testy Linux, build, kontrola typów, 26 testów Biblioteki i próba kolejki w przeglądarce. Każdy zapis ma wpis w historii.

## Biblioteka i Studio — 04.12.2026 (#65, #66, Studio #101)

- Produkcyjny odczyt korzysta z `https://pro.walldecor.pl/api/library/read`. Osobny `LIBRARY_STUDIO_TOKEN` jest ustawiony tylko na czas działania obu usług. Klucz IdoSell pozostaje w Studio. Anonimowy POST zwraca 401. Instrukcja w `docs/library-shop.md`.
- Pierwszy pełny przebieg zapisał 1024 pozycje polskiego menu. Kolejne odczyty co 7 dni oraz na żądanie w zakładce IdoSell. Produkty dotyczą przypiętych kolekcji. Spisu salonów i treści sklepu nie zmieniono.
- Osobne pola producenta i wzornika, sortowanie obu kolumn, filtr marki i widok „Bez producenta”. Przy odczycie starszych kart ręczna marka ma pierwszeństwo. Pozostałe nazwy są dzielone według słownika na początku lub końcu. Pełna nazwa nadal służy do wypożyczeń. Na kopii importu rozpoznano 951 kart, 60 wymaga uzupełnienia.
- Po poprawce #66 przypięto kartę 388 Arte Lanai do węzła 1146 po sprawdzeniu marki, nazwy, numeru i produktów. Odczyt 04.12 o 15:56 CET zakończony bez błędów. Na produkcji potwierdzono 44 produkty, 183 propozycje tagów do oceny i status „Na stronie”, mimo dawnego „nie” w arkuszu. Kompletność wydania pozostaje nieznana. Kolejny pełny odczyt od 11.12 o 15:35 CET. Pozostałe powiązania wymagają sprawdzenia.
- Na liście produkcyjnej zweryfikowano sortowanie malejące, wyszukanie Arte Lanai i 60 z 1011 kart w widoku „Bez producenta”. Wymagane testy Linux i publikacja obu obrazów zakończone powodzeniem. Po poprawce lokalnie przeszły 23 testy Biblioteki.
- Studio przeszło kontrolę typów, build, 666 testów i 146 scenariuszy przeglądarkowych. Lokalna Prisma wymagała utworzenia pustych plików tymczasowych baz przed migracją. W aplikacji sprawdzono sortowanie, filtr, formularz i szerokość 375 px. Znane błędy osobnego zestawu KSeF pozostają poza zakresem.

## Biblioteka wzorników — produkcja i import 04.12.2026 (#63)

- Wdrożono `31f3912`. Kopia, próba migracji i kontrola produkcji są opisane w `docs/GITHUB-ACTIONS-BUILD.md`. Wejście na `/biblioteka` i `/wyp` wymaga logowania.
- Po imporcie baza zawiera 1341 wierszy źródłowych, 1011 kart i 1189 egzemplarzy do potwierdzenia (Puławska 685, Jagiellońska 504). Kolejka obejmuje 22 wiersze. Późniejsze porównanie wartości obu zakładek wykazało dodatkowe „TAK” w K1023 bez nazwy. Pominięto ten wpis.
- Oba salony nadal wydają jak dotąd. Przed przełączeniem każdego salonu potwierdzić spis i przypisać otwarte pozycje (przy imporcie cztery na Puławskiej).
- Późniejsze podłączenie Studio opisano powyżej.

## Przychody z Subiekta — automat 9:00 i 20:00 z zapisem — 04.12.2026 (PR #64, wdrożone 04.12.2026 15:16)

Decyzja właściciela: po kilku dniach próby odczyt i „Zastosuj” mają działać same, 2 razy dziennie, dla obu salonów; „Odczytaj teraz” zostaje.

```
[x] `subiekt-auto-sync.ts`: sloty 09:00 i 20:00 Europe/Warsaw (`SUBIEKT_AUTO_SYNC_TIMES`, klucz `RRRR-MM-DDTHH:MM`) zamiast 07:30; pominięty slot nadrabiany po starcie
[x] `subiekt-auto-apply.ts`: zapis przychodów w tej samej transakcji co odczyt (`afterStore` w `refreshSubiektRevenue`). Bieżący i poprzedni miesiąc zawsze według Subiekta; starszy tylko, gdy zapisane kwoty były równe poprzedniemu odczytowi — kwot wpisanych ręcznie (cały 2025) automat nie zmienia. Salon bez dokumentów w odczycie zostaje bez zmian; kanał, którego dokumenty zniknęły, dostaje 0
[x] Błąd mapy magazynów: odczyt zapisany, przychody nie, status ERROR. Zmienione kwoty z poprzednimi wartościami w `CostAuditLog` (`revenue.subiekt.auto_apply`)
[x] Panel Subiekta na `/finance/revenue`: godziny automatu i wynik ostatniego przebiegu (gdy `SUBIEKT_BRIDGE_AUTO_SYNC=on`)
[x] Testy: `subiekt-auto-apply.test.ts`, sloty w `subiekt-auto-sync.test.ts`, prawdziwy przebieg na SQLite w `subiekt-auto-sync-scheduler.test.ts`; próba na działającym serwerze z atrapą mostka
[x] Produkcja: obraz `sha256:3fe03b69…b5b0` (`e4e542a`), `SUBIEKT_BRIDGE_AUTO_SYNC=on` w Coolify. Pierwszy przebieg OK: zmienione tylko cztery kwoty grudnia 2026, pozostałe 57 zapisów (w tym ręczny 2025) bez zmian. Import faktur UE ma osobny przełącznik `SUBIEKT_PURCHASES_AUTO_IMPORT` i pozostaje wyłączony
```

## Wypożyczenia wzorników · 03.12.2026

Wdrożono 03.12.2026 z PR #62, commit `8992e94`. Szczegóły w `docs/GITHUB-ACTIONS-BUILD.md`. W menu Operacje → Wypożyczenia (`/wyp`, także po zalogowaniu z tego adresu) administrator widzi oba salony, a aktywni pracownicy i kierownicy tylko przypisany PUL lub JAG. Migracja `20261203000100_sample_loans` dodaje trzy tabele. Migrację zastosowano na produkcji po próbie na kopii bazy.

Termin domyślny wynosi trzy dni kalendarzowe od wydania. Każda zmiana terminu i każdy zwrot mają własne potwierdzenie. Wydruk odtwarza stan z danego zdarzenia. Kaucja jest zwrotna, przechowywana w groszach i rozliczana niezależnie od zwrotu wzorników. Operacje w kasie salonu pozostają ręczne. Identyfikatorem egzemplarza jest jego nazwa w obrębie salonu. Przy kilku kopiach trzeba konsekwentnie stosować osobne oznaczenia.

Sprawdzono migracje SQLite, testy rejestru, menu i KSeF oraz przebieg od wydania do archiwum w Chromium. Pełny build Next wymagał usunięcia domyślnego argumentu strony KSeF. Filtry faktur działają jak dotychczas.

**Poprzednia aktualizacja:** 2026-11-30 (zobowiązania na dashboardzie z faktur KSeF — PR #60, wdrożone 30.11.2026 22:30 obrazem `sha256:d0686f1f…1d35`; „Uzupełnij netto” — PR #59, wdrożone 30.11.2026 22:09 obrazem `sha256:df7ac2a7…ae9b4`; październik odblokowany; wcześniej dashboard „Finanse firmy”: sprzedaż netto z Subiekta GT, wygaszony kanał Ecommerce, przycisk zamykania okresu — PR #57, wdrożone na produkcję 30.11.2026 21:24 obrazem `sha256:bf8b57fb…484b` z commita `9881204`, bez migracji; rejestr: `docs/GITHUB-ACTIONS-BUILD.md`)

## Dashboard — zobowiązania z faktur KSeF zamiast ręcznego wpisu — 30.11.2026 (PR #60, wdrożone 30.11.2026 22:30)

Było: „Netto” i „Środki po zobowiązaniach” w sekcji „Bieżące środki firmy” = saldo rachunków minus **ostatni ręczny wpis** w `CashLiabilitySnapshot` (przycisk „+ Aktualizuj zobowiązania” → `POST /api/cash/liabilities`; kwota przepisywana z Subiekta GT). Bez wpisu status „Brak stanu zobowiązań”.

Jest: zobowiązania = niezapłacone faktury dostawców ze skrzynki KSeF, dokładnie ta sama definicja co „Niezapłacone dokumenty” w `/finance/ksef` i na `/finance`: aktywne dokumenty (`isActiveInvoiceMoneyRow` — bez CANCELLED, bez szkiców importu OPEN/ARCHIVED) z `paymentStatus ≠ PAID`, w każdym statusie skrzynki (NEW, MAPPED, APPROVED, IGNORED), korekty z ujemną kwotą zmniejszają sumę. Kwota w PLN = `reportingGrossAmount` albo brutto dokumentu PLN; faktury walutowe bez przeliczenia pokazane osobno i nieodjęte. PARTIAL/UNKNOWN liczone pełną kwotą dokumentu (aplikacja nie zapisuje zapłaconej części) — karta to ujawnia.

```
[x] `src/lib/finance/supplier-liabilities.ts` — `summarizeSupplierLiabilities` (na `summarizeInvoicePayments` + `isActiveInvoiceMoneyRow`), `cashAfterSupplierLiabilities`, `loadSupplierLiabilities`; liczba po terminie (`overdue`, data biznesowa Europe/Warsaw)
[x] `actual-dashboard-data.ts` zwraca `supplierLiabilities` zamiast `latestLiability` (tabela `CashLiabilitySnapshot` i jej dane bez zmian, nieczytane)
[x] `cash-flow-row.tsx`: usunięty przycisk i modal „Aktualizuj zobowiązania”; link „Faktury do zapłaty: N · kwota” → `/finance/ksef?paymentStatus=OUTSTANDING`; „X PLN po fakturach do zapłaty”, progi i etykiety statusu bez zmian; dopiski: po terminie, waluty bez przeliczenia, częściowo zapłacone/nieustalone
[x] Ustawienia → opis progów: „saldo rachunków − niezapłacone faktury dostawców z KSeF”
[x] Filtr skrzynki KSeF „Wszystkie niezapłacone” (`paymentStatus=OUTSTANDING`): nowa wartość `VALID_PAYMENT_FILTERS` w `KsefInvoiceQuerySchema` (`VALID_PAYMENT_STATUSES` dla zapisu płatności bez zmian); `ksefPaymentFilterWhere` → `SUPPLIER_LIABILITY_WHERE` (nie PAID, nie CANCELLED, bez szkicu importu lub szkic APPROVED), więc lista i jej suma = kwota zobowiązań z dashboardu; UNPAID/PAID nadal dokładny status
[x] `/finance/ksef` czyta `?paymentStatus=` (`parseKsefPaymentFilter`; zła wartość = bez filtra, bez błędu) — pierwsza strona z serwera i pole „Płatność” startują z tym filtrem; zmiana/wyczyszczenie filtra aktualizuje adres (`history.replaceState`)
[x] Testy: `__tests__/unit/finance/supplier-liabilities.test.ts` (27), `__tests__/integration/finance/supplier-liabilities.test.ts` (11, SQLite: zgodność z `GET /api/finance/ksef/invoices`, filtr OUTSTANDING = zobowiązania, zła wartość → 400 w API i lista bez filtra na stronie), `dashboard-cash-snapshot.test.tsx` (8 nowych, 2 testy modalu usunięte), `ksef-inbox.test.ts` (schemat i `parseKsefPaymentFilter`), `ksef-inbox-view.test.tsx` (4: filtr z adresu, synchronizacja adresu)
```

Bez zmian: schemat bazy, `/api/cash/liabilities` (nieużywane przez UI), należności `ReceivableEntry` („zaległości” w karcie salda), kontekst AI (nie zawiera zobowiązań).

Decyzje właściciela (30.11.2026): faktury IGNORED i NEW liczą się do zobowiązań; płatność częściowa — pełna kwota dokumentu, bez zmiany schematu; link z dashboardu otwiera skrzynkę z filtrem niezapłaconych; `CashLiabilitySnapshot`, `/api/cash/liabilities` i `ReceivableEntry` zostają (ewentualne usunięcie osobnym, potwierdzonym krokiem). Otwarte: czy status „Dobry/…” pokazywać, gdy są faktury walutowe bez przeliczenia (teraz z ostrzeżeniem).

## Dashboard „Finanse firmy” — netto z Subiekta, Ecommerce, zamykanie okresu — 30.11.2026 (gałąź `naprawa-dashboard-finanse-dfb29f06`)

Diagnoza (dane produkcyjne, tylko odczyt): słupek netto miał tylko sierpień, bo sprzedaż netto brała się wyłącznie z ręcznej podstawy `BreakEvenRevenueBasis`, unieważnianej przy każdej zmianie brutto; brutto w `Revenue` zgadzało się z Subiektem co do grosza we wszystkich miesiącach sty–lis, a netto z `SubiektRevenueSnapshot.netAmount` nie było używane. Etykieta „Niepełne” w każdym miesiącu: wymagany kanał PUL·Ecommerce bez żadnej sprzedaży w Subiekcie (INT pusty) i brak jakiegokolwiek przycisku do `POST /api/finance/period-closes`.

```
[x] `src/lib/finance/revenue-net.ts` — wspólne rozstrzygnięcie sprzedaży netto salonu: najpierw Subiekt (każdy kanał brutto = odczyt co do grosza, kanał nieobecny = 0, walidacja znaku i |netto| ≤ |brutto|), potem ręczna podstawa netto; `resolveRevenueNet` przeniesione z `break-even-engine.ts`
[x] Dashboard (`ceo-net.ts`, `actual-dashboard.ts`, `actual-dashboard-model-data.ts`) i próg rentowności (`break-even-engine.ts`, `break-even-data.ts`, także sugestia historyczna) czytają `SubiektRevenueSnapshot` przez `loadSubiektRevenueCells` (tylko baza, bez mostka); `CenterNet.revenueSource`, `BreakEvenSalonReport.revenueNetSource`, `RevenueNetGap.subiektGross`
[x] UI: podpowiedź „Zastosuj odczyt z Subiekta” przy rozjechanym brutto, „netto z Subiekta / wpisane ręcznie” w tabeli salonów, w progu rentowności „· z Subiekta GT” i bez ręcznego formularza netto dla takiego salonu
[x] Kanał ECOMMERCE wygaszony (decyzja właściciela): `COST_CENTER_CHANNELS.PUL = SALON, MONTAZ`, `ACTIVE_REVENUE_CHANNELS` w widokach całej firmy, domyślna mapa `PUŁ:PUL,MAG:JAG,INT:PUL` (INT liczony w Puławskiej według rodzaju); wartość zostaje w `REVENUE_CHANNELS` do ewentualnego przywrócenia
[x] Zamykanie okresu: `POST|DELETE /api/finance/period-closes` (Zod, tylko zakończony miesiąc, wpis `finance.period.close|reopen` w `CostAuditLog`), przycisk „Zamknij okres / Otwórz ponownie” na dashboardzie dla zakończonego miesiąca
[x] Testy: `revenue-net.test.ts`, `period-closes-route.test.ts`, rozszerzone `ceo-net`, `break-even-engine`, `actual-dashboard-view`, `break-even-view`, mapowanie Subiekta; E2E `finance-revenue-subiekt.spec.ts` (Zastosuj → dashboard z netto z Subiekta → zamknięcie i otwarcie okresu) zielony
[x] Produkcja: `SUBIEKT_BRIDGE_WAREHOUSE_MAP` w Coolify zmieniona na `PUŁ:PUL,MAG:JAG,INT:PUL` (produkcja i preview); PR #57 wdrożony 30.11.2026 21:24 — dashboard pokazuje przychody netto z Subiekta w sty–lis, wynik netto kwi–wrz i lis
```

Bez zmian (decyzja właściciela): sty–mar 2026 zostają bez wyniku netto — koszty z arkusza (`ActualEntry`) sprzed przejścia na KSeF nie mają netto.

[x] Październik 2026: netto faktury PL/3/10/2026 uzupełnione 30.11.2026 (700 zł, VAT 0) przez szkic importu (cofnięcie → edycja → zatwierdzenie); koszty netto października 313 524,00 zł, różnica netto 86 290,17 zł. Uwaga: dokumenty ze szkicem importu poprawia się w szkicu — „Uzupełnij netto” (#59) dotyczy faktur bez szkicu.

[x] „Uzupełnij netto” (30.11.2026, gałąź `fill-invoice-net`): zatwierdzonej faktury nie dało się poprawić, a netto można było podać tylko przy dodawaniu. `PATCH /api/finance/ksef/invoices/[id]/net` (ADMIN, Zod, rezerwacja zapisu przez `withAiQueueMutation`, blokada dokumentów z importu) → `src/lib/finance/invoice-net-fill.ts`: tylko PLN, tylko gdy netto brak (nigdy nie nadpisuje), VAT domyślnie brutto − netto, netto + VAT = brutto co do grosza, uzupełnia też zdarzenia kosztowe APPROVED/DRAFT z tej faktury, odmawia przy zamkniętym okresie, wpis `invoice.net.fill` w `CostAuditLog`. Przycisk „Uzupełnij netto” w wierszu skrzynki KSeF. Testy: `invoice-net-fill.test.ts`, `ksef-inbox-view.test.tsx`.

[x] PR #60 (zobowiązania z KSeF, filtr `OUTSTANDING`) wdrożony 30.11.2026 22:30 obrazem `sha256:d0686f1f…1d35`: Netto 265 767,51 PLN po 146 fakturach do zapłaty (240 029,88 PLN).

**Następna sesja:** zamykanie zakończonych miesięcy przyciskiem na dashboardzie po rozstrzygnięciu oczekujących dokumentów KSeF; później usunięcie ręcznych zobowiązań i należności (osobno, z potwierdzeniem skasowania danych).

## Wynagrodzenia: arkusz miesiąca, automat, stawka godzinowa, wykonawcy poza HR — plan 24.11.2026

Plan i decyzje właściciela: `docs/plans/2026-11-24-payroll-ux-simplification.md`. Każdy etap to osobne zgłoszenie, gałąź i wdrożenie.

[x] Etap 1 — Arkusz miesiąca: kwoty w wierszach, podpowiedzi z poprzedniego miesiąca, zatwierdzenie i korekta jednym kliknięciem, numer listy płac na miesiąc, B2B poza listą płac (Opus)
[x] Etap 2 — Automat 1. dnia miesiąca, etykieta „zmiana po zatwierdzeniu", powiadomienia, szacunek kosztu z ostatniego zatwierdzonego miesiąca (Opus)
[x] Etap 3 — Stawka godzinowa: godziny × stawka, „Zatwierdź godziny" w wierszu, przypomnienie przed wypłatą (Opus)
[x] Etap 4 — Wykonawcy (B2B) poza HR: zakładka „Wykonawcy", ukrycie w czasie pracy, urlopach, raportach (Sonnet, przegląd Opus) — #45, gałąź `hr-contractors-45`, dowód: `docs/evidence/2026-11-24-hr-contractors.md`
[x] Etap 5 — Uporządkowanie strony szczegółów rozliczenia (Sonnet) — #46, gałąź `payroll-details-46`, dowód: `docs/evidence/2026-11-24-payroll-details.md`
[x] Scenariusz finałowy „miesiąc właściciela" na czystej bazie — `e2e/hr-payroll-owner-month.spec.ts` (10 kroków, zielony); ręczna próba właściciela jeszcze przed nim

Zgłoszenia: #42 (etap 1, `ready-for-agent`), #43, #44, #45, #46 — kolejne dostają etykietę po scaleniu poprzedników.

Etap 1 (#42) zbudowany 24.11.2026: `src/lib/hr/contractors.ts` (reguła wykonawcy, `STAFF_WHERE`), `src/lib/payroll/carryover.ts` (podpowiedź i znaczniki), `getPayrollSheet` / `settleEmployeeMonth` / `submitPayrollSheet` w `service.ts` (kroki akcji wydzielone z `applySettlementAction`), `GET|POST /api/hr/payroll/sheet`, `PUT /api/hr/payroll/months/[month]`, tabela `PayrollMonth` (migracja `20261124120000_payroll_month`), przebudowany `payroll-month-view.tsx`. Testy: `__tests__/unit/hr/payroll-carryover.test.ts`, `__tests__/integration/hr/payroll-sheet-flow.test.ts`, `e2e/hr-payroll-sheet.spec.ts`.

Etap 2 (#43) zbudowany 24–25.11.2026: kolumna `PayrollSettlementVersion.origin` (`MANUAL` | `AUTO_CARRYOVER`, migracja `20261124180000_payroll_auto_carryover` z odtworzonym triggerem niezmienności), autor „Automat” (`src/lib/payroll/system-actor.ts`), przebieg `runPayrollAutoCarryover` (`src/lib/payroll/auto-carryover.ts`) przez `settleEmployeeMonth` (nowe pola `origin`, `approvalNote`), harmonogram `src/lib/payroll/auto-carryover-scheduler.ts` (1. dnia od 6:00, codzienne powiadomienie o zmianach od 7:00) rejestrowany w `src/instrumentation.ts`, zmiana po zatwierdzeniu tylko na wejściach wpływających na wypłatę (`src/lib/payroll/pay-inputs.ts`) z akcją „Kwota aktualna” (`POST /api/hr/payroll/settlements/[id]/acknowledge-changes`, zdarzenie `settlement.changesAcknowledged`), przełącznik `GET|PUT /api/hr/payroll/automation` i panel w „Ustawienia płac” (`/hr/payroll/rates`), pieczątka „Zatwierdzone automatycznie” na arkuszu, szacunek kosztu z ostatniego zatwierdzonego miesiąca (`estimateSource` w `getMonthlyEmployerCosts`). Testy: `__tests__/unit/hr/payroll-auto-carryover.test.ts`, `__tests__/integration/hr/payroll-auto-carryover.test.ts`, rozszerzony `payroll-employer-cost-flow.test.ts`, `e2e/hr-payroll-automation.spec.ts` (+ runner `e2e/payroll-automation-run.ts`). **Automat po wdrożeniu jest wyłączony** — włącza go właściciel w Ustawieniach płac; pierwszy przebieg 1. dnia następnego miesiąca.

Po przeglądzie etapu 2: codzienne powiadomienie o zmianach obejmuje bieżący i poprzedni miesiąc (zmiana z ostatniego dnia miesiąca, zwolnienie doniesione później), a przerwany przebieg automatu daje powiadomienie „automat nie dokończył przebiegu” zamiast ciszy.

Etap 3 (#44) zbudowany 25.11.2026, bez zmiany schematu: wyliczenie brutto z godzin i netto z proporcji (`src/lib/payroll/hourly.ts`, gałąź godzinowa w `carryover.ts`, znacznik `HOURLY_NO_HOURS`), blokady nadgodzin nie dotyczą stawki godzinowej (`summary.ts`), „Zatwierdź godziny” w wierszu arkusza (`POST /api/hr/payroll/sheet/approve-hours`, wspólne zatwierdzanie wpisu w `src/lib/hr/time-tracking/approve-entry.ts`, także w trasie Czasu pracy), panel nadgodzin na stronie szczegółów bez „Wypłata / Czas wolny” dla stawki godzinowej, przypomnienie przed wypłatą (`src/lib/payroll/pay-reminder.ts`, slot `payroll_pay_reminder_last_month`). Testy: `__tests__/unit/hr/payroll-hourly.test.ts`, `__tests__/integration/hr/payroll-hourly-flow.test.ts`, `e2e/hr-payroll-hourly.spec.ts` (runner: tryb `remind`). **Przypomnienie działa niezależnie od przełącznika automatu** — po wdrożeniu na produkcję właściciel dostanie je w najbliższym dniu przypomnienia (decyzja do potwierdzenia przy wdrożeniu, patrz raport).

Etap 4 (#45) zbudowany 27.11.2026, bez zmiany schematu (D12): zakładki „Pracownicy” / „Wykonawcy” z licznikami na `/hr/employees` (`?kind=contractors`), parametr `kind=staff|contractors|all` w `GET /api/hr/employees` (domyślnie `all`; każde wywołanie z HR podaje `kind`, `EmployeeSelect` wymaga go jawnie), „Dodaj wykonawcę” (formularz z rodzajem umowy B2B na stałe), profil wykonawcy tylko z danymi podstawowymi i etykietą „Wykonawca zewnętrzny”, `STAFF_WHERE` we wszystkich listach HR (czas pracy, grafik wraz z kopiowaniem i szablonem, nadgodziny, urlopy, salda, eksporty, raporty, PDF, struktura, listy przełożonych), brak przenoszenia sald na nowy rok i brak ustawiania limitu urlopu dla wykonawcy (D21). Pełna tabela decyzji dla każdego zapytania: `docs/evidence/2026-11-24-hr-contractors.md`. Testy: `__tests__/integration/hr/contractor-visibility.test.ts`, `e2e/hr-contractors.spec.ts`.

Etap 5 (#46) zbudowany 27.11.2026, bez zmiany schematu: strona szczegółów z „Kwoty i zatwierdzenie” (`POST /api/hr/payroll/settlements/[id]/settle` przez `settleEmployeeMonth`; korekta zatwierdzonego wymaga powodu), zwijane `<details>` („Koszt pracodawcy i podział”, „Wersje”, „Historia zmian”), numer listy płac tylko do odczytu z `PayrollMonth`, bez paska etapów i „rewizji”; jedyna zmiana w `src/lib/payroll/service.ts`: opcjonalne `correctionReason` w `settleEmployeeMonth`. Scenariusz finałowy `e2e/hr-payroll-owner-month.spec.ts` (czerwiec/lipiec 2026) zielony. Znany problem testów: `hr-contractors.spec.ts` uruchomiony przed specyfikacjami płac zostawia karty UoP, które psują `hr-payroll-automation` i `hr-payroll-sheet` — osobno zielone.

Produkcja: etap 1 wdrożony 25.11.2026 (obraz z commita `4a65119`, migracja `20261124120000_payroll_month`; wiersz w rejestrze w `docs/GITHUB-ACTIONS-BUILD.md`).

**Następna sesja:** ręczna próba „miesiąca właściciela” przez właściciela na produkcji; włączenie automatu w „Ustawieniach płac” przed 1.12.2026, jeśli grudzień ma się zatwierdzić sam (włączenie nigdy nie uruchamia bieżącego miesiąca); zgłoszenie #52 (nieaktualny test E2E katalogu montaży).

## Faktury UE z Subiekta i uzgodnienie płatności — 18.11.2026 (gałąź `eu-invoice-mcp-bridge-6f82721a`)

Plan: `docs/superpowers/plans/2026-11-18-subiekt-eu-invoices-and-payment-reconciliation.md`. Mostek: repo `walldecor-bridge`, gałąź `bridge/purchases`, plik przekazania `docs/PLAN-PURCHASES-2026-11-18.md` (Codex na SERWER).

[x] Klient mostka `fetchPurchaseDocuments` (`GET /api/purchases/documents`, zakres `purchases:read`, miesiąc po miesiącu, odrzuca `truncated`)
[x] `src/lib/finance/subiekt-purchase-matching.ts` — dopasowanie FZ/KFZ ↔ `KsefInvoice` (externalId `subiekt:<id>` → numer KSeF → cyfry NIP + numer obcy; niejednoznaczne nie są zgadywane) i klasyfikacja płatności
[x] `src/lib/finance/subiekt-purchases.ts` — import tylko faktur zagranicznych (bez numeru KSeF, NIP z prefiksem ≠ PL albo waluta ≠ PLN przy braku polskiego NIP) jako `KsefInvoice` `source = "SUBIEKT"`, kwoty PLN z Subiekta, reguły dostawców (KFZ bez automatycznej klasyfikacji); pierwszy import od `SUBIEKT_PURCHASES_IMPORT_FROM` (2026-01-01), potem 60 dni wstecz; duplikaty ignorowane; bez migracji Prisma
[x] `GET /api/finance/subiekt-purchases/reconciliation`, `POST /api/finance/subiekt-purchases/import` (ADMIN)
[x] Panel „Subiekt GT — faktury zakupu” na `/finance/ksef` (tylko gdy mostek skonfigurowany): import, „Sprawdź rozliczenia” → „Do odhaczenia w Subiekcie” / „Opłacone w Subiekcie, otwarte w aplikacji” / „Opłacone w aplikacji, brak w Subiekcie” (6 miesięcy)
[x] Codzienny import w slocie 07:30 przy `SUBIEKT_PURCHASES_AUTO_IMPORT=on`
[ ] Mostek `purchase_documents` + sonda na SERWER (Codex) — wymagane przed wdrożeniem
[ ] Coolify: `SUBIEKT_BRIDGE_TOKEN` z `sales:read,purchases:read`, `SUBIEKT_PURCHASES_IMPORT_FROM=2026-01-01`, później `SUBIEKT_PURCHASES_AUTO_IMPORT=on` razem z `SUBIEKT_BRIDGE_AUTO_SYNC=on` (główny przełącznik harmonogramu — bez niego import dzienny się nie uruchomi)
[x] Poprawki po przeglądzie: zatwierdzanie faktur `SUBIEKT` do kosztów (+ filtr „Subiekt GT” w kosztach), brak pobierania XML KSeF dla faktur z Subiekta, dopasowanie po samym numerze (brak NIP, ±31 dni) → „niejednoznaczne”, dokumenty bez rozrachunku w GT (`is_paid = null`, także KFZ) jako zapłacone bez daty
[ ] Pierwszy import ręcznie z panelu + przegląd „niejednoznacznych”

[x] 20.11.2026: lista „Opłacone w aplikacji, brak w Subiekcie” obejmuje tylko dostawców obecnych w Subiekcie w sprawdzanym okresie (towar do odsprzedaży); pozostałe koszty są pomijane z licznikiem „Pominięto N…”

Decyzje: faktury UE wprowadzane wyłącznie w Subiekcie; WNT — kwota faktury = kwota płacona dostawcy; do Subiektu nic nie zapisujemy (Sfera ewentualnie później).

**Następna sesja:** po dowodzie z mostka (raport sondy D1–D5) — test end-to-end na prawdziwym mostku, wdrożenie, pierwszy import.

---

## Przychody z Subiekta GT — Loop 4 mostka walldecor-bridge — 02.11.2026 (gałąź `feat/subiekt-bridge-revenue`)

Plan: `PLAN-WALLDECOR-BRIDGE-2026-11-01.md` w repo walldecor-portal (Loop 4). Dowód: `docs/evidence/2026-11-02-subiekt-revenue-loop4.md`.

```
[x] Migracja `20261102120000_subiekt_revenue_snapshot`: tabela `SubiektRevenueSnapshot` (rok × miesiąc × magazyn × rodzaj towar/usługa, mapowanie na centrum/kanał, brutto/netto, liczba dokumentów, czas odczytu)
[x] `src/lib/finance/subiekt-bridge-client.ts` — klient REST mostka (token w nagłówku, timeout 20 s, walidacja zod, błędy domenowe po polsku bez tokena i stack trace)
[x] `src/lib/finance/subiekt-revenue.ts` — mapa magazynów (`SUBIEKT_BRIDGE_WAREHOUSE_MAP`, domyślnie `PUŁ:PUL,MAG:JAG,INT:PUL:ECOMMERCE`; od 30.11.2026 `PUŁ:PUL,MAG:JAG,INT:PUL`), odczyt 13 miesięcy, snapshoty, widok per komórka, „Zastosuj” (komórka / cały miesiąc) przez `RevenueEntrySchema` i wspólny `upsertRevenueEntry` (`revenue-store.ts`, używany też przez `POST /api/revenue`)
[x] `src/lib/finance/subiekt-auto-sync.ts` + `src/instrumentation.ts` — codzienny odczyt 07:30 Europe/Warsaw, jeden przebieg na dzień, tylko gdy `SUBIEKT_BRIDGE_AUTO_SYNC=on`
[x] API ADMIN: `POST /api/finance/subiekt-revenue/refresh`, `POST /api/finance/subiekt-revenue/apply`
[x] UI `/finance/revenue`: wiersz „Subiekt” w komórce (kwota, dok., różnica/zgodne), „Zastosuj” per komórka, „Zastosuj wszystkie w miesiącu”, panel „Ostatni odczyt” / „Odczytaj teraz”, ostrzeżenie o nieprzypisanych magazynach, stan „Mostek niedostępny — dane z …”; Cała firma tylko do odczytu; bez konfiguracji jedna linijka „Mostek Subiekt nie jest skonfigurowany”
[x] Czat finansowy: blok `subiektRevenue` w `buildFinanceAiContext` (ładowany serwerowo w `chat-http.ts`, bez sieci z workera)
[x] Testy: Vitest 4 pliki nowe (mapowanie, klient, harmonogram, UI) + integracyjny na świeżej bazie SQLite; Playwright `e2e/finance-revenue-subiekt.spec.ts` z atrapą mostka (`e2e/subiekt-bridge-mock.ts`); walidator `scripts/validate-subiekt-revenue.mjs`
[x] Po przeglądzie PR #37: zdanie interpretacji `subiektRevenue` dla czatu, harmonogram odporny na rzucony błąd (slot zwalniany, ponowienie po 5 min; jeden prawdziwy tick udowodniony testem integracyjnym z atrapą HTTP), „Zastosuj wszystkie w miesiącu” w jednej transakcji, `kind: INNE` jako ostrzeżenie (nigdy nie stosowane), liczby z mostka przez `z.coerce.number()`, jawne `isAdmin`, `aria-describedby`
```

**Do wykonania przez użytkownika (poza repo):** prawdziwy mostek na PC `SERWER` + Tailscale na VPS; zmienne `SUBIEKT_BRIDGE_*` w Coolify; porównanie 2 miesięcy z raportem sprzedaży GT przed pierwszym „Zastosuj” (Loop 7 planu mostka). Nie wdrożone.

## KSeF — pasek zaznaczenia i terminy płatności — 27.10.2026 (PR #29, #34, #35)

- Pasek zaznaczonych faktur: klik w sumę kopiuje ją (`4523,69`), edytowalne pole „Tytuł przelewu" z numerami faktur, przycisk „Kopiuj", licznik znaków `N / 140` (czerwony po przekroczeniu). Kod: `ksef-selection-bar.tsx`.
- Lista faktur: delikatne tło wiersza + pasek z lewej wg dni do terminu dla każdej faktury poza `PAID` (także `UNKNOWN`/`PARTIAL`): 6–7 dni słomkowy, 3–5 bursztyn, 1–2 morela, dziś koral, po terminie róż; dopisek „jutro" / „po terminie: N dni". Logika: `src/lib/finance/ksef-due-urgency.ts`, testy `ksef-due-urgency.test.ts` i `ksef-bulk-selection.test.tsx`.
- **Wdrożono 27.10.2026 11:28** (main `59a1b60`, obraz `sha256:2219392a…fc548`, bez migracji, `running:healthy`); zweryfikowane w plikach JS i na żywej liście.
- Lekcja: wdrożenie = ustawienie `WALLDECOR_APPROVED_IMAGE` na nowy digest + deploy; sam „Deploy" bez nowego digestu uruchamia stary obraz mimo statusu `finished`.

## Montaże — finisz modułu — 26.10.2026 (gałąź `walldecor-install-status-5df92ac3`)

```
[x] Merge `origin/organic-lingonberry` (PR #20, cyfrowy protokół odbioru, #12–#19) z aktualnym `main`; konflikt tylko w CONTEXT.md (sekcja „Montaże” pod Language)
[x] Testy dostosowane do scalenia: globalny mock `next/font/local` w vitest, migracje odbioru po zestawie hardening w teście governance, historyczna fikstura InstallationFile przez raw SQL, mock `listAcceptanceCandidates` i rozpakowanie font-scope w testach strony instalatora
[x] Karta montażu: formularze „Dodaj produkt” / „Dodaj pomiar” zwinięte za przyciskami (produkt: nazwa + kod, reszta pod „Więcej pól”); „Pomiary ogólne pomieszczenia (n)” jako details; panel „Do ustalenia” w trybie kompaktowym gdy nic nie jest otwarte; odwołane wizyty pod „Pokaż odwołane (n)”
[x] Link do formularza klienta wysyłany e-mailem z aplikacji: PATCH `/api/installations/[id]/client-link` `action: SEND_EMAIL` (reuse aktywnego linku lub nowy 21-dniowy, `markClientLinkSent` dopiero po dostarczeniu, nowy link cofany przy błędzie wysyłki); panel z głównym przyciskiem „Wyślij link klientowi e-mailem”, „Oznacz jako wysłany” pod „Zarządzaj linkiem”
[x] Formularz klienta: akceptacja opłaty za podjazd renderowana raz nad „Wyślij formularz”; po wysłaniu widoczne nazwy przesłanych plików (publiczna projekcja `files`: tylko READY, bez identyfikatorów)
[x] Runbook wdrożenia: `docs/runbooks/installation-acceptance-release.md` (build GHCR, migracja próbna na kopii bazy nowym obrazem, zgoda na digest, próba na żywo, rollback)
[x] Stale lokatory E2E „Dodaj zakres w …” → `/^Dodaj (kolejną )?pracę w …$/` (calendar-ui, catalog)
```

Weryfikacja: `typecheck:app` PASS; Vitest 291 plików PASS, 1 FAIL (`ksef-sync.test.ts`, 11 testów, pre-existing na main); `next build` PASS; Playwright chromium: acceptance-protocol, card, client-form ×2 PASS PASS; calendar-ui PASS po poprawce lokatorów; catalog FAIL pre-existing (spec `installations-catalog.spec.ts` opisuje stary katalog z typami i produktami, usunięty 25.08.2026 — do przepisania osobno).

**Blokery wdrożenia (decyzje właściciela):**
- Produkcja nie ma `INSTALLATION_MEDIA_API_URL` / `INSTALLATION_MEDIA_API_TOKEN` — załączniki, pliki klienta i zdjęcia w protokole nie działają; protokół i PDF bez zdjęć działają. Serwer mediów = osobny krok.
- Pierwsze wdrożenie przez pipeline GHCR wymaga: push + PR (build walidacyjny), merge do `main` (publikacja), migracja próbna na kopii (runbook, krok 2, z terminala na VPS — brak SSH i brak `execute` w Coolify beta.463 z tej sesji), zgoda na digest, `WALLDECOR_APPROVED_IMAGE`.
- W logach produkcji błąd `mkdir /app/.next/standalone/.next/cache` — nie blokuje health, sprawdzić po wdrożeniu.

**Wdrożono 26.10.2026 16:02** (PR #31 → main `64ab504`, obraz `sha256:672f6efb…77ec31`, 55 migracji, `running:healthy`; szczegóły w `docs/GITHUB-ACTIONS-BUILD.md`). Produkcja bez serwera mediów — decyzja: v2 modułu.

**Wdrożono 26.10.2026 18:17** (PR #32 → main `40637b6`, obraz `sha256:e9f58f95…52fd9e`, bez migracji, `running:healthy`): poprawki UX po teście na żywo (menu mobilne, tło dropdownów, wersje protokołów, powrót z `/p/<token>` i z instrukcji) oraz rozbudowane e-maile alertów z linkiem do karty.

**Następna sesja:** po wdrożeniu próba na żywo wg runbooka, zamknięcie #12–#19; później: przycisk „Wyślij ponownie” dla linku już wysłanego, persystencja adresata (`sentTo`), serwer mediów na produkcji.

---

## Budowanie poza VPS — 14.10.2026

- Przygotowano `.github/workflows/build-image.yml`: PR sprawdza pełny obraz,
  `main` publikuje osobną wersję i digest w GHCR; workflow nie wdraża produkcji.
- `Dockerfile` pozostaje źródłem pełnego builda. `Dockerfile.coolify` służy tylko
  do pobierania obrazu wskazanego przez `WALLDECOR_APPROVED_IMAGE`.
- Auto Deploy i Preview Deployments w istniejącej aplikacji Coolify są wyłączone.
- Procedura wyboru obrazu, zgody, wolumenów i rollbacku:
  `docs/GITHUB-ACTIONS-BUILD.md`.
- Sprawdzenia: actionlint PASS, niezależny przegląd bez błędów blokujących,
  pełny Docker build PR na GitHubie PASS (run `38600445959`, 5m25s), sprawdzenie
  mostka PASS i odmowa działania bez zatwierdzonej referencji PASS. Publikacja
  GHCR PASS (run `38602323897`, 6m46s), prywatność pakietu i odmowa anonimowego
  pobrania potwierdzone. Logowanie VPS tokenem wyłącznie `read:packages` oraz
  pobranie dokładnego digestu `linux/amd64` potwierdzone;
  wdrożenie produkcyjne nie zostało zatwierdzone ani wykonane.

## Zamknięcie miesiąca (dawniej Wykonania) — 02.10.2026 (gałąź `improve-module-ux`)

```
[x] Migracja 20261002090000_run_item_recurring: ChecklistRunItem.recurring (domyślnie true)
[x] Lista /operations/runs: przycisk „+ Rozpocznij miesiąc", baner „<miesiąc> nie ma jeszcze zamknięcia", sekcje „Do zrobienia" / „Zamknięte", linijka „Następne: …", status „Gotowe do zamknięcia" (podpowiedź), „Zamknij miesiąc"
[x] Nowe wykonanie = kopia zadań z poprzedniego miesiąca (tylko „powtarzaj co miesiąc"); 409 przy duplikacie miesiąca (UI przekierowuje do istniejącego wykonania)
[x] Szczegół wykonania: pole wyboru „Gotowe" (1 klik), dodawanie / edycja / usuwanie zadań, przełącznik „Powtarzaj co miesiąc", przeciąganie (dnd-kit), „Zamknij miesiąc" bez blokady, „Otwórz ponownie"; zamknięte wykonanie tylko do odczytu
[x] Menu: „Wykonania" → „Zamknięcie miesiąca", usunięto „Centrum"; /operations przekierowuje na /operations/runs; Szablony poza menu (strona działa pod adresem)
[x] Niezmienniki po stronie serwera: zadanie z usuniętą procedurą da się dalej edytować (istnienie procedury sprawdzane tylko przy zmianie powiązania); wykonanie inne niż otwarte jest tylko do odczytu także na serwerze (nazwa i okres → 409, sam status zawsze wolno); zmiana okresu na miesiąc, który ma już wykonanie tego szablonu → 409 z `runId` (jak przy starcie miesiąca)
```

Testy: moduł Operacje + sidebar 534 PASS (jednostkowe operacje 191, integracja na prawdziwym pliku SQLite 42, komponenty 279, pozostałe shared — sidebar i nawigacja — 22); E2E `e2e/operations-month-closing.spec.ts` 1 PASS; Vitest całość 3681 PASS, 11 FAIL — wszystkie w `ksef-sync.test.ts` (pada tak samo na bazie gałęzi `e24be58`, poza zakresem zmian); typecheck PASS, build PASS; lint zmienionych plików czysty (pełny `npm run lint` zgłasza błędy w wygenerowanym, ignorowanym przez git `src/generated/prisma` oraz w 3 plikach, których ta gałąź nie zmienia).

Spec: `docs/superpowers/specs/2026-10-02-month-closing-ux-design.md`. Plan: `docs/superpowers/plans/2026-10-02-month-closing-ux.md`.

**Następna sesja:** zebrać uwagi po pierwszym użyciu w miesiącu (listopad 2026) — ewentualnie przypisywanie osób do zadań z poziomu wykonania.

**Do zrobienia później (drobne):**
- Niepoprawny JSON w body zwraca 500 w nowych routach operacji (i w starszych routach) — dodać wspólną osłonę na `req.json()`.
- Zakładka w `content-visibility-matrix.tsx` nadal nazywa się „Wykonania".
- `getOperationModules` w `src/lib/operations/queries.ts` nie ma już wywołań (po usunięciu huba `/operations`).
- Zmiana kolejności zadań (`run-detail-client.tsx`): gałąź sukcesu wywołuje `setError(null)` bezwarunkowo, bez sprawdzenia numeru żądania — może zgasić komunikat błędu z innej operacji.
- Utwardzenie E2E (`e2e/operations-month-closing.spec.ts`): dodatnia asercja menu przed negatywną dla „Centrum", zawężenie lokatora „tylko ten miesiąc" do wiersza zadania, `afterAll` bez wywołania `assertQaDatabase()` (jak w `beforeAll`).
- Edycja szablonów nie jest już dostępna z menu — tylko pod adresem `/operations/templates`.
- PATCH zadania sprawdza „wykonanie otwarte" poza transakcją zapisu — minimalne okno, w którym zamknięcie wykonania może wyprzedzić zapis.
- `getRunDisplayStatus` w `run-factory.ts` jest przetestowane, ale nieużywane (reguła „gotowe do zamknięcia" jest wpisana wprost na liście i w szczególe wykonania).
- Miesiąc w banerze (zegar serwera) i domyślny miesiąc w oknie startu (zegar przeglądarki) mogą się różnić przez 1–2 h na granicy miesiąca.
- Zduplikowane testy `useStartRun` przez `StartMonthBanner` i `StartRunButton` — można je skrócić.
- Edytor okresu w szczególe wykonania pokazuje ogólny błąd zapisu także przy 409 (miesiąc już ma wykonanie) — można dodać link do istniejącego wykonania.

---

## Umowy kosztowe — 01.10.2026 (#25, gałąź `cost-contracts`)

```
[x] Migracja 20261001090000_cost_contracts: umowa, kwoty i podział JAG/PUL od miesiąca (append-only + cofanie), audyt; triggery blokują usuwanie
[x] Koszt umowy liczony automatycznie w każdym miesiącu obowiązywania (od 04/2026 do bieżącego), bez VAT i składek, jako koszt stały
[x] Wynik firmy i salonów, pulpit netto i próg rentowności („w tym umowy kosztowe”)
[x] Poufne umowy niewidoczne dla ról innych niż ADMIN
[x] Ekran /finance/contracts (ADMIN): dodanie, zmiana kwoty i podziału od miesiąca, zakończenie umowy, cofanie wpisów
```

Testy: jednostkowe 13, integracja na świeżej bazie 10, próg rentowności +1, pulpit netto +1; Vitest 3175 PASS (poza `ksef-sync.test.ts`, pada też na `main`), build PASS.

## Koszt pracodawcy w wynikach firmy i Pasek wynagrodzenia — 30.09.2026 (#21, gałąź `employer-cost-results`)

```
[x] Migracja 20260930090000_payroll_employer_cost: stawki pracodawcy, zwolnienia, podział JAG/PUL, źródło kosztu i podział w wersji (triggery append-only)
[x] Koszt pracodawcy wyliczany z brutto × stawki per rodzaj rozliczenia (UoP / UZ / Zarząd), każda składka zaokrąglana osobno; ręczne nadpisanie jako OVERRIDDEN
[x] Kadrowa podaje tylko brutto i netto; podgląd wyliczonego kosztu w formularzu
[x] Blokady zatwierdzenia: brak podziału dla osoby w GLOBAL; stawki/zwolnienia zmienione po potwierdzeniu kadrowej
[x] Kontrakt getMonthlyEmployerCosts: zatwierdzone lub szacunek z podstawy (bez nadgodzin/premii), MISSING z powodem; B2B poza listą
[x] Wynik firmy i salonów (/finance) oraz pulpit CEO: koszt pracodawcy jako koszt stały od 04/2026 do bieżącego miesiąca, oznaczenie „szacunek”
[x] MANAGER/EMPLOYEE: gdy w salonie w miesiącu jest 1 osoba, cały koszt pracodawcy miesiąca idzie tylko do sumy firmy (GLOBAL)
[x] Próg rentowności: koszt pracodawcy salonu w kosztach stałych, status actual/estimate zamiast stałego „brak kosztu z HR”
[x] Ekrany: /hr/payroll/rates (stawki, ADMIN), panel „Koszt pracodawcy i podział” w rozliczeniu, /hr/my-pay (pasek brutto/netto pracownika)
[x] Rodzaj umowy „Zarząd” w karcie pracownika
[x] Przed wdrożeniem: właściciel potwierdził brak ręcznych kosztów z wynagrodzeniami od 04/2026
[x] Wdrożone na produkcję 2026-09-30 (PR #23, `34ecdc1`); poprawki PR #24
[ ] Po wdrożeniu: potwierdzić stawki z księgową, ustawić podział zarządu, uzupełnić rozliczenia 04–09/2026
```

Testy: Vitest 3131 PASS (pada tylko `ksef-sync.test.ts` — 11 testów, pada też na czystym `main`), nowe: jednostkowe kosztu pracodawcy 25, finansowe 16, próg rentowności +6, integracja 23 na świeżej bazie.

## HR: miesięczne rozliczenia wynagrodzeń — 22.09.2026 (gałąź `monthly-salary-settlement`, lokalnie)

```
[x] Schemat + migracja 20260922120000_hr_payroll_settlements (grosze Int, CHECK-i, triggery niezmienności, 1 obowiązująca wersja / pracownik-miesiąc)
[x] Podstawa wynagrodzenia z datą obowiązywania (tylko dopisywanie, cofanie z powodem)
[x] Szkic rozliczenia: nadgodziny z kalendarza HR (tylko zatwierdzone TimeEntry), wypłata vs czas wolny, wykrywanie zmian kalendarza
[x] Premie i korekty z historią zmian (przed/po/powód/autor)
[x] Dane kadrowej osobno: ostateczne brutto, netto, pełny koszt pracodawcy (bez wyliczania); zmiana danych po potwierdzeniu je unieważnia
[x] Zatwierdzenie → niezmienna wersja; korekta = nowa wersja zastępująca poprzednią (brak podwójnego kosztu)
[x] API /api/hr/payroll/* tylko ADMIN (+ reguła w proxy), UI /hr/payroll i /hr/payroll/[id]
[x] Kontrakt dla etapów 2 i 3: src/lib/payroll/contracts.ts (getEffectivePayrollCosts, getOwnPayrollStatements)
[x] Etap 2: prywatny ekran „Moje wynagrodzenia” → /hr/my-pay (#21)
[x] Etap 3: przekazanie kosztu do finansów / Break-even → getMonthlyEmployerCosts (#21)
```

Wyniki: Vitest 3034 PASS, integracja płac 35/35 i E2E 3/3 na świeżej bazie (z restartem serwera i odmową dostępu), typecheck i build PASS.
Szczegóły i ograniczenia: [docs/evidence/2026-09-22-payroll-settlement.md](docs/evidence/2026-09-22-payroll-settlement.md). Kontrakt: [docs/plans/2026-09-22-payroll-data-contract.md](docs/plans/2026-09-22-payroll-data-contract.md).

## Kalendarz urlopów — dodawanie przez kliknięcie (2026-09-30)

- [x] `/hr/leave` (tylko ADMIN): kliknięcie pustego dnia lub przeciągnięcie po dniach jednego pracownika otwiera dialog „Dodaj urlop” z wypełnionym pracownikiem i datami. Zaznaczenie zatrzymuje się przed pierwszym zajętym dniem; dni z istniejącym wnioskiem nadal otwierają popover.
- [x] Mechanika bez zmian: ten sam `POST /api/hr/leave-requests`, wniosek ze statusem `pending`. Przycisk „Dodaj urlop” zostaje jako druga ścieżka.
- [x] Nowy `leave-request-dialog.tsx` (wspólny dla przycisku i kalendarza); `LeaveRequestForm` dostał `initialStartDate`/`initialEndDate`; `AbsenceCalendar` — prop `canCreate`.
- [x] Fix: `AdminLeaveButton` odświeża stronę (`router.refresh()`) po zapisie, a `AbsenceCalendar` synchronizuje stan z nowymi propsami serwera — wcześniej nowy urlop nie pojawiał się bez przeładowania.
- [x] Testy: `__tests__/unit/hr/absence-calendar-selection.test.tsx` (8), test prefillu w `leave-request-form.test.tsx`. Bez obsługi dotyku (świadomie).

## Automatyczna synchronizacja KSeF (2026-09-23)

- [x] Synchronizacja KSeF uruchamia się sama codziennie o **07:00 i 15:00 (Europe/Warsaw)** — bez klikania „Synchronizuj z KSeF”.
- [x] Logika wydzielona do `src/lib/finance/ksef-sync-service.ts` (`runKsefSync`, `withKsefSyncLock`); `POST /api/finance/ksef/sync` korzysta z serwisu i zwraca 409, gdy inna synchronizacja trwa.
- [x] Harmonogram w procesie serwera: `src/instrumentation.ts` → `src/lib/finance/ksef-auto-sync.ts` (sprawdzenie co 5 min, jeden przebieg na slot, nadrabianie slotu pominiętego po restarcie). Działa w imieniu pierwszego aktywnego ADMIN.
- [x] Ustawienia → KSeF: przełącznik „Automatyczna synchronizacja” (`ksef_auto_sync_enabled`, domyślnie włączona) i status ostatniego uruchomienia (`ksef_auto_sync_last_*`). Zmienna `KSEF_AUTO_SYNC=off` wyłącza harmonogram na poziomie serwera, `=on` włącza go w dev.
- [x] Testy: `__tests__/unit/finance/ksef-auto-sync.test.ts` (16), pełny pakiet 2998 PASS, typecheck i build PASS, smoke test standalone — harmonogram zapisał wynik slotu.
- [x] **Wdrożone na produkcję 2026-09-23** (PR #11, `412d639`). Pierwszy przebieg automatyczny: slot 15:00, status OK — pobrano 925, nowe 1, zaktualizowane 924.
- [x] Fix builda Coolify (`47b8b0b`): `next/font/google` padał w Dockerze (`google/loader.js:122`, brak URL pliku czcionki od Google). Czcionki self-hosted w `src/app/fonts/` (woff2 latin+latin-ext, licencje OFL) przez `next/font/local` w `src/app/fonts.ts` — build nie zależy już od fonts.googleapis.com.

## Pulpit CEO — wykres roczny i netto (2026-09-22)

Gałąź `w-walldecor-app-wdro-roczny-wy`. Na `/` i `/dashboard` (tylko ADMIN) pod nagłówkiem „Finanse firmy” jest wykres styczeń–grudzień. Kliknięcie słupka ustawia `?year=&month=` i przeładowuje karty poniżej. Układ kart, kasy i alertów został. `/finance` nie dostało tego widoku.

Sprzedaż netto bierze się z `BreakEvenRevenueBasis` i obowiązuje tylko, gdy snapshot brutto jest równy aktualnej sumie kanałów salonu. Brak albo nieaktualny snapshot daje formularz zapisu przez istniejące `revenue.save`. Koszt netto firmy to suma netto dokumentów (`netAmount`, a gdy go nie ma — brutto minus zapisany VAT). Brak, waluta bez PLN i wpisy sprzed kwietnia 2026 nie są zamieniane na zero ani na brutto/1,23. Podział na salony przy kilku częściach faktury jest oznaczony jako niepewny. Różnica nazywa się „Różnica po znanych kosztach netto”. Od 30.09 (#21) pulpit dolicza koszt pracodawcy z rozliczeń płac do kosztów netto (bez VAT) — patrz sekcja kosztu pracodawcy.

Odbiór lokalny: testy jednostkowe pulpitu i netto, test SQLite loadera, `next build`, Playwright (zapis 8 500 zł przy brutto 10 300 zł, odczyt po przeładowaniu, zmiana miesiąca, pracownik nie wchodzi na pulpit).

## Bieżąca praca: faktury spoza KSeF i wspólne AI

Izolowany checkout `walldecor-invoice-ai`, gałąź `feat/invoice-import-codex-ai`, baza `391518d`. Właściciel zatwierdził publikację i wdrożenie 12 września; przygotowanie produkcji trwa, aplikacja nie została jeszcze przełączona. [Zatwierdzony plan i bramki](docs/plans/2026-09-10-invoice-import-codex-ai.md).

**Stan bieżący, 12 września:** mieszana paczka rzeczywistego OAuth, ręczna obsługa AUTH, rozstrzyganie KSeF i ryzyka UI odebrane lokalnie. Końcowe poprawki duplikatów i bezpiecznego Markdown przeszły SPEC/QUALITY; 2653 testy, typecheck oraz świeży build PASS. Lokalny amd64 przeszedł ZERO-tools, lecz próba blokady sesji zatrzymała się przed oceną mechanizmu; wymagany odbiór natywny. [Końcowy raport lokalny i warunki publikacji](docs/plans/2026-09-12-invoice-final-local-acceptance.md). Poniższe punkty są chronologicznym dziennikiem: starsze oznaczenia „jeszcze przed odbiorem” zastępują nowsze wyniki.

- Wspólny model danych rzeczywistych dashboardu/czatu, jawna kompletność i oddzielenie braków od zera — testy i niezależny przegląd lokalny wykonane.
- Addytywna trwała kolejka `AiJob`/`AiQueueLease`, priorytet czatów, prawa właściciela, ponowienia, blokada i ochrona przed spóźnionym wynikiem — testy rzeczywistej SQLite, w tym oczekiwanie na blokadę po wygaśnięciu terminu.
- Oba API czatów oraz wszystkie ich panele przechodzą na `202 {job}` i autoryzowane GET/retry. Anthropic usunięty z czynnej ścieżki i deklarowanych zależności. Nowy wykonawca nie ma płatnego fallbacku.
- Przypięty Codex `0.153.4`, `gpt-5.6-luna/low`, własny katalog możliwości bez narzędzi; test z lokalnym sztucznym serwerem obejmuje PNG, ścisły JSON i wymuszone próby narzędzi. To nie jest dowód rzeczywistego OAuth.
- Lokalny odbiór przygotowanej części: **1846/1846 testów**, typecheck, build, zakresowy lint i Playwright PASS. Pięć syntetycznych zadań po rzeczywistych API, role, QUOTA/retry, desktop/telefon i trwałość po restartach Next. Zero faktur/kosztów powstałych z testowych pytań. [Raport i granice dowodów](docs/plans/2026-09-10-shared-ai-local-acceptance.md).
- Historia AI blokuje twarde usunięcie konta kontrolowanym 409 również przy wyścigu; można je dezaktywować. Nie usuwamy historii. Przygotowany obraz ma prywatne katalogi UID 1000/0700 i domyślnie uruchamia tylko walidację.
- Bramka Linux ARM64 z 11 września: rzeczywisty minimalny obraz, ZERO-tools, blokada między kontenerami i po SIGKILL nadzorcy PASS; kontrola negatywna wykryta. Poprawiono składnię logowania i granicę argumentów obraz/stdin, przebudowano obraz i powtórzono bramki. Pełna regresja **1897/1897 PASS**, aktualne typecheck aplikacji/skryptów i build PASS. [Dowody i granice](docs/plans/2026-09-11-shared-ai-linux-acceptance.md).
- Właściciel ukończył dedykowane logowanie. Rzeczywisty smoke **3/3 PASS**: syntetyczna faktura, finanse i encyklopedia. Jedna wcześniejsza próba miała nieodtworzone `VALUE_MISMATCH`; ręczna kontrola odczytu nadal wymagana.
- Rzeczywiste **oba czaty UI/OAuth, wznowienie oczekującego pytania po restarcie i cofnięcie roli PASS**: trzy udane zadania inferencji, czwarte `ACCESS_REVOKED` bez próby modelu. Osobny rzeczywisty test z pustym OAuth: `BLOCKED/AUTH` + drugie zadanie wstrzymane bez próby, stan i komunikaty zachowane po restarcie. Sesja właściciela nie została cofnięta. Zero faktur/kosztów, integralność SQLite i sprzątanie PASS.
- Błędy loginów testowych, importu TypeScript i powtórzonego nagłówka fixture usunięto w harnessie, bez osłabiania asercji. Końcowa pełna regresja **1949/1949 PASS**, 216 plików, bez pominięć; bieżący typecheck i produkcyjny build (143 strony) PASS. [Komplet dowodów i ograniczenia](docs/plans/2026-09-11-shared-ai-linux-acceptance.md).
- Fundament szkiców: cztery nowe tabele, addytywna migracja `20260911150000_invoice_import_drafts`, niezmienny audyt, trwałe powiązanie z fakturą oraz ochrona ręcznych pól przed wynikiem AI. **11/11 testów zakresowych PASS** po niezależnym review; świeży łańcuch i aktualizacja wcześniejszego łańcucha zachowują dane oraz integralność SQLite. To jeszcze nie jest upload ani zatwierdzanie.
- Poprawiony helper zatwierdzania zachowuje źródło MANUAL/KSEF; brakujące przeliczone netto/VAT waluty obcej pozostają `null`. **10/10 testów helpera i dotychczasowej ścieżki approve PASS**, osobne przeglądy zgodności i jakości bez blokad. Sumy listy i ostrzeżeń walutowych wymagają jeszcze osobnej poprawki.
- Prywatny magazyn oryginałów: dokładne bajty, UUID/SHA-256, kontrolowany rozmiar, uprawnienia, brak nadpisywania i kompensacja tylko wskazanego pliku. Po review dodano synchronizację katalogu nadrzędnego także przy ponowieniu pierwszego zapisu. **24/24 testy rzeczywistego filesystemu PASS**, lint oraz oba przeglądy bez pozostałych blokad. Podłączenie do HTTP i trwałego wolumenu jeszcze przed odbiorem.
- Serwis szkiców: aktualne prawa ADMIN, paczki właściciela, limit 20, deduplikacja SHA, wersjonowane akcje i ochrona ręcznych danych. Wynik AI oraz zakończenie zadania zapisują się w jednej transakcji; stare wyniki nie zmieniają szkicu. Po obu przeglądach dodano wymuszoną awarię końcowego audytu: **48/48 testów serwisu i kolejki PASS**, bez pominięć. Osobny transport HTTP wykonawcy: **5/5 PASS** z rzeczywistym lokalnym nasłuchem. Zatwierdzanie kosztu i endpointy importu pozostają do podłączenia.
- Wspólne helpery finansowe: znane sumy PLN oddzielone od liczby i kwot nieprzeliczonych walut; pełne kwoty dokumentów PARTIAL/UNKNOWN nie są nazywane pozostałym saldem. Zmiana kompletnego miesiąca wymaga ID aktualnego zamknięcia, zachowuje jego pełny audyt i oznacza okres do sprawdzenia. **20/20 testów zakresowych PASS**, oba przeglądy zakończone; test późnej awarii obejmuje cofnięcie wcześniejszych zapisów i mutacji wywołującego. Integracja z widokami i zatwierdzaniem jeszcze przed odbiorem.
- Walidacja zatwierdzenia i tożsamości dokumentu: jawne wymagane dane, data graniczna, blokada innych typów, dokładne zaokrąglenie groszy oraz odrębne PLN. Pełne identyfikatory zagraniczne pozostają w danych; puste kanoniczne identyfikatory nie tworzą fałszywych duplikatów. **46/46 testów i oba przeglądy PASS**. To polityka danych, jeszcze nie odbiór transakcji zatwierdzania.
- Inspekcja oryginałów i renderer: rzeczywisty Poppler, deterministyczne obrazy 1–10 stron, ograniczenia czasu/rozmiaru, prywatne pliki tymczasowe i ograniczone środowisko procesów. Po niezależnym przeglądzie dodano kontrolę APNG, zakończenia PNG/JPEG i struktury WebP. **29/29 testów PASS**, w tym rzeczywisty 10-stronicowy PDF; oba przeglądy bez blokad. Ten dowód dotyczy lokalnych binariów, nie zaktualizowanego obrazu Linux.
- Transakcje importu approve/revoke przeszły oba niezależne przeglądy. **45/45 testów rzeczywistej SQLite PASS**: dwa różne szkice tego samego dokumentu zatwierdzane równolegle tworzą jeden koszt; awaria końcowego audytu cofa także revoke i unieważnienie kompletności miesiąca. Ponowne zatwierdzenie zachowuje to samo ID faktury i historyczne części wycofanego kosztu.
- Sumy w obu producentach listy, kondycji firmy i progu rentowności używają wspólnych reguł PLN; wycofane importy pozostają widoczne, ale nie wpływają na aktywne sumy. Po obu przeglądach sprawdzono także starszy format podsumowań. Świeży wspólny zestaw z powyższą transakcją i multipart: **98/98 PASS**, 10 plików. To test kodu, jeszcze nie odbiór dashboardu przez przeglądarkę.
- Prywatny upload/original oraz 7 plików tras importu są podłączone: list/detail/edit/actions/approve/revoke/file/history. Konfiguracja katalogów jest leniwa i zamknięta na brak ustawień; odrzuca ścieżki publiczne, nakładające się katalogi i dowiązania. Oryginał ma kontrolę bajtów, MIME i SHA-256, prywatne nagłówki oraz nazwę UTF-8. Oba przeglądy API PASS; poprawiono drobny przypadek query `__proto__`. **8/8 testów HTTP z prawdziwą bazą i plikami PASS**, w tym wywołanie przez klienta przeglądarkowego; osobno 4 testy konfiguracji, 2 tras i 3 regresji multipart PASS.
- Oryginał dociera do wykonawcy wyłącznie przez aktualny lease i wiązanie szkicu, kontrolowane przed i po odczycie. Transport sprawdza MIME/długość/SHA, limit 10 MiB, czas i anulowanie; renderer zachowuje obrazy do zakończenia Codexa. Oba niezależne przeglądy PASS; świeży test rzeczywistego transportu HTTP **5/5 bez pominięć**. Zaktualizowany obraz i odczyt importu przez OAuth pozostają do osobnego odbioru; nie uruchomiono produkcji.
- Klient przeglądarkowy i prywatny podgląd przeszły przeglądy zgodności i jakości. Utrwalono dodatkowe regresje strumienia, limitu, czasu, utraty odpowiedzi i zmiany dokumentu. Przy błędzie dekodowania URL pliku zwalnia się od razu. **25/25 testów klienta, podglądu i HTTP PASS**; rzeczywisty adapter approve/revoke sprawdzony wraz z idempotencją i skutkami SQLite. PDF w prawdziwej przeglądarce i cały ekran importu nadal wymagają odbioru.
- Podłączono wejście „Dodaj faktury” na istniejącej liście i bezpośrednie otwieranie trwale powiązanego szkicu. Takie faktury są wyłączone ze starych edytorów oraz zbiorczego oznaczania płatności; OPEN/ARCHIVED są jawnie poza kosztami, a płatność PARTIAL/UNKNOWN ma odrębne etykiety. **35/35 testów listy/SSR/API PASS**. Końcowy przegląd tej integracji jest jeszcze otwarty.
- Ostatnie stosowanie reguł po synchronizacji KSeF działa we wspólnej transakcji rezerwującej zapis przed odczytem. **16/16 testów sync i ochrony starych writerów PASS**. Pozostałe ścieżki aktualizacji z KSeF i rozstrzyganie różnic pozostają do podłączenia przed końcowym odbiorem.
- Edytor importu przeszedł osobne przeglądy zgodności i jakości: chroni niezapisane pola i podstawę potwierdzenia waluty, blokuje cofnięcie przy nieaktualnej wersji oraz ujawnia błędne pola. Przywrócono gotowe menu Radix z obsługą klawiatury i blokadą po zmianie stanu. **31/31 testów edytora/helpera PASS**; niezależne próby fokusu, klawiatury i otwartego menu po zmianie stanu również bez usterek. W testach pozostaje drobne ostrzeżenie synchronizacji React/Radix.
- Główny workspace i integracja listy mają **SPEC oraz QUALITY PASS** po poprawkach utraty odpowiedzi PATCH, brakującej waluty, historii przy zmianie dokumentu i przejścia ze starego edytora części. Niepewny zapis nigdy nie przechodzi automatycznie do zatwierdzenia. Domknięto także dwa drobne przypadki odświeżania komunikatu/historii; ponowny niezależny QUALITY PASS, **50/50 testów obu widoków PASS** i aktualny typecheck.
- Aktualna pełna regresja: **241 plików, 2294/2294 testy PASS, zero pominięć**, 11 września 18:55, z rzeczywistym przypiętym CLI przeciwko syntetycznemu lokalnemu serwerowi bez OAuth. Pierwszy przebieg sandboxowy zatrzymał jeden test na `listen EPERM`; powtórzenie z dostępem do lokalnych portów przeszło bez zmiany kodu. Bieżący typecheck, zakresowy lint i produkcyjny build **145 stron PASS**. To nadal nie jest odbiór jednej faktury przez OAuth.
- Nowszy przebieg 19:04: **2302 PASS / 1 FAIL**. Test timeoutu renderera nie znalazł pliku śladu procesu; przyczyna jest diagnozowana, a bramka pełnej regresji ponownie otwarta. Produkcyjny build po najnowszych poprawkach UI przeszedł. Nie wykonano jeszcze nowego odczytu OAuth.
- Przyczyną powyższej awarii był wyścig startu procesu w teście z limitem 1 s; kod produkcyjny nie wymagał zmiany. Po oczekiwaniu na oba PID-y i deterministycznym wymuszeniu deadline nowa pełna regresja **241 plików, 2305/2305 PASS, zero pominięć**, 19:09. Dodatkowo domykana jest obsługa odrzucenia w ścieżce awaryjnej samego testu.
- Nowy obraz importu Linux ARM64 `sha256:bda6aeaf318510dc9f4fd0676f5b3037aa6dddebf5482203d801cf6fd81e8aab` ma zgodne hashe plików z checkoutem oraz syntetyczne dowody ZERO-tools i blokady sesji; nie wysłano go do produkcji. Skrypt pojedynczego odbioru UI/OAuth na czystej SQLite przeszedł osobne SPEC i QUALITY, **15/15 testów PASS**: dodatnia weryfikacja zatrzymania kontenera, rzeczywisty multipart odmowy dostępu, obsłużone przerwanie i prywatny screenshot awarii. Rzeczywista próba nie została jeszcze uruchomiona.
- **Jedna faktura — rzeczywisty UI/OAuth PASS**, przebieg `1789146924713-f3ca02c5`: upload i podgląd przed odczytem, dokładny JSON przed ręczną poprawką, klasyfikacja JAG/Stały, koszt 123 PLN na dashboardzie, rzeczywiste pobranie z SHA, cofnięcie i ponowne zatwierdzenie 246 PLN z tym samym ID faktury. Restart zachował plik, historię i jedną próbę AI. Niezależny audyt SQLite/SHA/uprawnień i kontrola screenshotów PASS. Pierwsza próba przed uploadem ujawniła przekierowanie zamiast JSON 401; wąska poprawka proxy przeszła oba przeglądy, 15 testów i nowy build. [Raport, dowody i granice](docs/plans/2026-09-11-invoice-single-oauth-acceptance.md).
- Cofnięte importy OPEN/ARCHIVED nie zwiększają także licznika oczekujących i nie blokują kompletności przez historyczny zapis faktury. Test rzeczywistej SQLite obejmuje approve 123 → revoke 0 → zmianę miesiąca/kwoty → archiwizację, zachowanie historii i nadal oczekującą zwykłą fakturę 50. Osobne SPEC i QUALITY PASS; świeże **12/12 testów modelu, strony i SQLite PASS**. Zatwierdzenie po cofnięciu nadal tworzy jeden aktywny koszt.
- Addytywna tabela obserwacji KSeF `InvoiceKsefReconciliation` przeszła SPEC i QUALITY: trwałe powiązanie z oryginalnym szkicem, wersja, snapshot i granice rozmiaru. Poprawki blokują zastępowanie rekordów również przez ukryte aliasy SQLite; `WITHOUT ROWID` ma rzeczywisty test zgodności wygenerowanego klienta Prisma. **12/12 testów migracji PASS**, także świeży łańcuch, aktualizacja wcześniejszego łańcucha i restart bez zmiany istniejącego kosztu 123 PLN. Serwis rozstrzygania i UI nie są jeszcze podłączone.
- Usunięto z synchronizacji KSeF wnioskowanie o zapłacie z braku terminu oraz fikcyjną datę zapłaty równą dacie wystawienia. Nowa faktura bez potwierdzenia otrzymuje UNKNOWN/null; synchronizacja zachowuje dotychczasowe pola płatności istniejącej faktury. Wąskie SPEC i QUALITY PASS, świeże **19/19 testów sync i ochrony starych writerów PASS** oraz typecheck. Reguły jawnych znaczników XML są przygotowywane osobno; nie wykonano automatycznej korekty danych historycznych.
- Dopasowanie KSeF i świadome rozstrzygnięcia są podłączone. Obserwacja zachowuje fakturę, koszt, klasyfikację i oryginał; zmienia wyłącznie snapshot, wersję szkicu i audyt. KEEP_LOCAL jest decyzją, a nie pozorną zgodnością; APPLY_TO_DRAFT wymaga OPEN, chroni klasyfikację i ręczne dane przed spóźnionym AI. Każda nowa różnica ponownie blokuje zatwierdzenie. Przeglądy domeny, HTTP, synchronizacji oraz list SPEC/QUALITY PASS. Rzeczywisty zakres SQLite synchronizacji: **25/25**, domena **52/52**, HTTP **4/4**, podsumowania list **6/6**; m.in. współbieżne zatwierdzenie podczas pobierania XML, rollback końcowego audytu, cache, pełne identyfikatory, odmowa po zmianie roli i brak dodatkowego kosztu.
- Ekran pokazuje zapis administratora obok różnic KSeF, status rozstrzygnięcia i instrukcję cofnięcia kosztu przed APPLY. Brak/nieaktualny odczyt blokuje zatwierdzenie, nie zapis poprawek. Po utracie odpowiedzi ponawiane jest dokładnie to samo żądanie; po drugiej utracie odświeżane są szczegół i obie listy bez deklarowania sukcesu. Oznaczenia konfliktów korzystają z rzeczywistych liczników, nie `externalId`. Oddzielne SPEC/QUALITY wszystkich wycinków PASS; **53/53 testy hooka/workspace/edytora**, panel **32/32**, inbox + bulk selection **40/40**. Usunięto wyłącznie testowe ostrzeżenia Radix przez prawidłowe oczekiwanie na otwarcie menu.
- Regresja 12 września 12:22: **2570 PASS, 2 testy opt-in pominięte**. Oba uruchomiono następnie z przypiętym CLI i wyłącznie lokalnym sztucznym dostawcą: **2/2 PASS**, bez OAuth. Aktualny `typecheck:app` i produkcyjny build **145 stron PASS**, build ID `iWG9l6LT7mMJy_v8e2dQk`. Nie jest to jeszcze końcowy odbiór paczki ani wdrożenie.
- **Odbiór KSeF UI/SQLite PASS**: zgodność → konflikt → KEEP → nowy konflikt → anulowanie/potwierdzenie zmiany zamkniętego miesiąca → revoke → APPLY → oddzielne approve. Jedna faktura, 123 VOID i jeden aktywny koszt 369 PLN, zgodny dashboard, identyczny pobrany oryginał, restart i telefon 390 px bez poziomego przepełnienia. Niezależny audyt bazy/audytów/SHA i kontrola zrzutów PASS. Nadejście KSeF zasymulowane, zero OAuth i zero prób AI. [Dokładne dowody i granice](docs/plans/2026-09-12-invoice-ksef-ui-acceptance.md).
- **Rozszerzony odbiór UI PASS**: dwie rzeczywiste karty i podwójne kliknięcie dają 200/409 oraz tylko jeden nowy koszt; przeniesienie daty wrzesień→październik wymaga zgody na oba zamknięte okresy (dashboard 0/369 PLN); przerwany rzeczywisty multipart nie zwiększa liczby szkiców/plików/zadań/kosztów, ponowienie wskazuje duplikat. Osobny odczyt SQLite/SHA/zrzutów PASS; szczegółowe granice w raporcie KSeF UI.
- **Mieszana paczka UI/OAuth PASS**, run `1789210854836-39e08cae`: 6 wejść → 4 oryginały i 4 rzeczywiste odczyty po jednej próbie, 1 duplikat, 1 uszkodzony PDF odrzucony. Dwustronicowy EUR odczytany; pusta strona i ujemna korekta nie tworzą kosztów. Ręczne potwierdzenie 430 PLN dla 100 EUR + 123 PLN daje dokładnie 2 aktywne koszty i dashboard 553 PLN. Next/bezczynny worker restart, 5 pobrań i historia zachowane. Niezależny audyt SQLite/SHA/zrzutów PASS.
- **Brak logowania i ręczna obsługa UI PASS**, run `1789210797204-965851dc`: pusty OAuth, BLOCKED/AUTH/1; ręczne zatwierdzenie jednego kosztu 123 PLN; pominięcie/archiwizacja/przywrócenie/nowy odczyt pustego dokumentu, Next-only restart i 4 pobrania. Końcowe joby AUTH/1, CANCELLED/0, QUEUED/0; worker tylko raz uruchomiony, sesja właściciela nietknięta. [Raport obu odbiorów](docs/plans/2026-09-12-invoice-batch-manual-acceptance.md).
- Regresja 12 września 13:02: **2620/2620 PASS, 253 pliki, zero pominięć**, z rzeczywistym CLI i syntetycznym dostawcą; `typecheck:app` PASS. Końcowy przegląd integracji w toku; nie jest to jeszcze zgoda na wdrożenie.
- Końcowy przegląd wykrył dwie poprawione luki: starszy formularz pozwalał powielić koszt importu, a Markdown encyklopedii mógł automatycznie pobrać adres obrazu z odpowiedzi modelu. Wspólna atomowa deduplikacja create/approve, pełny zagraniczny identyfikator i przycisk istniejącego dokumentu przeszły oddzielne SPEC/QUALITY (141/109 testów). Renderer obrazów AI zwraca wyłącznie opis tekstowy, zachowując formatowanie i jawnie klikane linki; SPEC/QUALITY i niezależne 20/20 PASS.
- Odbiór przeglądarkowy duplikatów `1789212004439-aca60623` PASS na świeżym buildzie `g1oUIEPrwMYhq9zCtnhyo`: realne POST 409/201/409, odczytowy GET po testowym 503 → realne 200, zachowany formularz, pełny DE123456789 i tylko jeden aktywny koszt 369 PLN. Druga odrębna faktura legacy 17 PLN pozostaje NEW bez kosztu. Niezależny odczyt SQLite/SHA i trzech zrzutów PASS; zero prób AI. [Dowody](docs/plans/2026-09-12-invoice-ksef-ui-acceptance.md).
- Regresja po obu poprawkach, 12 września 13:18: **2653/2653 PASS, 255 plików, zero pominięć**; `typecheck:app`, scoped ESLint wszystkich zmienionych plików, `git diff --check` i produkcyjny build **145 stron PASS**. CLI opt-in korzysta wyłącznie z lokalnego sztucznego dostawcy bez OAuth.
- Nadal wymagane: odbiór docelowego amd64/środowiska, zgoda na commit/push, backupy/migracja klonu i wdrożenie.
- Lokalny obraz amd64 `sha256:574999e9ae63b60912061fb870cb159fe923af604b47127eebc29007be2d54e9`: zgodne 14 hashy runtime, UID1000, katalogi 0700, ZERO-tools **4/4 PASS** z kompletnymi syntetycznymi żądaniami. Niezależny audyt siedmiu requestów PASS. Test blokady na ARM/emulowanym amd64 zakończył się przed snapshotem; nie zaliczono go. W odtworzeniu exit133/OOMKilled=false i błąd pliku tymczasowego `ThreadContextFcntl.cpp`; dokładna przyczyna niepotwierdzona. Własne kontenery i syntetyczne wolumeny usunięto, dowody zachowano. Nie zmieniono zabezpieczeń ani sesji właściciela.

**Przygotowanie wdrożenia, 12 września:** uzupełniono wykluczenia prywatnych danych z kontekstu Dockera oraz jawny wybór lokalnego socketu w natywnej bramce Linux. Dodano `WALLDECOR_SKIP_SEED=true` dla istniejącej prawidłowej bazy: po kopii i migracjach pomija seed odtwarzający identyfikatory checklist; świeża baza i nieprawidłowe wartości flagi są odrzucane. Pełna regresja po poprawkach: **2729/2729**, 257 plików PASS. Osobna spójna kopia produkcyjnej SQLite przeszła kontrolę integralności; nie wykonano migracji produkcji ani przełączenia czatów.

**Następny krok:** publikacja zatwierdzonego kodu, odbiór natywnego amd64, docelowego OAuth i migracji klonu, a następnie kontrolowane przełączenie produkcji. Cały plan importu nadal nie jest ukończony.

## Aktualny zakres finansowy — 10.09.2026

Gałąź `feat/finance-actuals-cash-ledger`, odizolowany checkout `walldecor-ksef`. Lokalny odbiór zakończony; 10.09.2026 właściciel zatwierdził commit i push tej gałęzi. Merge i wdrożenie nie są objęte tą zgodą. Poniższe ustalenia zastępują historyczne opisy planu sprzedaży i dashboardu M3/M4; nie zmieniają budżetów kosztowych.

- [x] Przychody: wyłącznie miesięczne rzeczywiste kwoty brutto po korektach, zastępowanie zapisu, brak/zero/ujemna korekta, opcjonalny stan na dzień, import/eksport CSV. Historyczne `RevenueBudget` zachowane; czynne endpointy planu zwracają 410 po autoryzacji.
- [x] `/` i `/dashboard`: wspólny model, wybrany miesiąc i sumy narastające, brak fallbacku do planu, kontrola kompletności i porównywalności r/r, istniejące alokacje kosztów, środki osobno od wyniku.
- [x] `/cashier` + `GET/POST /api/cashier`: ręczny start, aktualne uprawnienia, dzienne wpływy/operacje, kasa stała, policzona gotówka, zamknięcie, depozyt, odbiór i osobne przeliczenie, ograniczona audytowana korekta, historia i filtry.
- [x] Migracja addytywna `20260910070000_finance_actuals_cashier`: `Revenue.asOfDate` i pięć tabel kasy. Brak automatycznego uruchamiania salonów i przypisywania rachunków.
- [x] Lokalny odbiór: 1657/1657 testów PASS, build/TypeScript, migracje clean+upgrade, browser UI/API+role+restart, zakresowy lint i niezależny przegląd. [Raport i warunki publikacji](docs/superpowers/plans/2026-09-10-finance-cashier-acceptance.md).
- [ ] Publikacja po zgodzie właściciela, kopii SQLite i weryfikacji wdrożenia.
- [ ] Uruchomienie PUL/JAG: potwierdzone rachunki, daty i salda startowe oraz właściwe pola raportu Subiekta; nie zgadywać ani dublować istniejącej gotówki.

Kontrakt: [finanse i kasa salonu](docs/superpowers/specs/2026-09-10-finance-cashier-design.md). Etapy i dowody: [plan wykonania](docs/superpowers/plans/2026-09-10-finance-cashier-plan.md). Nowa logika: `src/lib/cashier/`, `src/lib/finance/actual-dashboard*.ts`; UI kasy: `src/components/cashier/`. Testy pełnego przebiegu: `scripts/validate-finance-cashier.mjs`; migracje: `scripts/validate-finance-migrations.mjs`.

---

## Status ogólny

```
M1  — Project Bootstrap           [x] Ukończone (2026-03-01)
M2  — Budżet: Planowanie          [x] Ukończone (2026-03-02)
M3  — Budżet: Wykonanie (+ P&L)   [x] Ukończone (2026-03-02)
M4  — Dashboard KPI + CSS         [x] Ukończone (2026-03-02)
M5  — Alerty i przypomnienia      [ ] Nie rozpoczęta  ← NASTĘPNY
M6  — HR: Pracownicy              [x] Ukończone (2026-03-28)
M7  — HR: Urlopy i nieobecności   [x] Ukończone (2026-03-28)
M8  — HR: Czas pracy              [x] Ukończone (2026-03-28)
M9  — Migracja danych             [ ] Nie rozpoczęta
M10 — Operacje / Playbook         [x] MVP start (2026-05-18)
```

---

## Kamienie milowe MVP

### M1 — Project Bootstrap ✅ UKOŃCZONE
**Cel:** Działająca aplikacja z logowaniem, baza z seed data
```
[x] create-next-app (TypeScript, Tailwind, App Router) — Next.js 16, Node 25
[x] Prisma schema + SQLite + pierwsza migracja — Prisma 5.22
[x] Seed: 3 centra kosztów + 9 kategorii + 116 podkategorii + konto Admin
[x] NextAuth v4 — logowanie, role, JWT middleware
[x] Docker Compose (app container + volume na walldecor.db)
[x] Layout: sidebar (ciemny, 7 pozycji), header z dropdownem
[x] git init + .gitignore (walldecor.db, .env.local)
```
**Decyzje techniczne M1:**
- Prisma 5.22 (zamiast 7.x — SQLite w Prisma 7 wymaga adaptera)
- SQLite enums → String (SQLite nie obsługuje native enumów)
- Design: ciemny sidebar #1E1E1E + beż #E4DCD1 (WallDecor brand)

---

### M2 — Budżet: Planowanie ✅ UKOŃCZONE
**Cel:** Admin może ustawić budżet roczny per kategoria per lokal
```
[x] Widok siatki budżetu (kategorie × 12 miesięcy × lokal)
[x] Edycja budżetu inline (tylko ADMIN) z nawigacją klawiaturą
[x] Przełącznik lokalizacji: JAG / PUL / GLOBAL
[x] Walidacja Zod — kwoty, brak ujemnych wartości
[x] API: GET /api/budget, POST /api/budget (upsert)
[x] API: POST /api/subcategories, PUT /api/subcategories/[id], DELETE /api/subcategories/[id]
[x] UI: dodawanie / zmiana nazwy / usuwanie podkategorii (ADMIN + MANAGER)
[x] Wykresy budżetu (BarChart per kategoria)
[x] Testy jednostkowe: 7 testów (__tests__/unit/budget.test.ts)
```

---

### M3 — Budżet: Wykonanie ✅ UKOŃCZONE
**Cel:** Admin/Manager wpisują rzeczywiste koszty i obrót; widok plan vs actual
```
[x] Widok ActualsGrid: plan │ real per miesiąc + % wykonania + collapse/expand
[x] API: GET /api/actuals, POST /api/actuals (upsert, ADMIN + MANAGER)
[x] Moduł przychodów: RevenuePlanGrid + RevenueActualsGrid
[x] API: GET /api/revenue-budget, POST /api/revenue-budget
[x] API: GET /api/revenue, POST /api/revenue
[x] P&L widok: KPI karty + grouped bar chart + tabela sumaryczna
[x] SubCategory.isFixed Boolean (dla BEP) — migracja: add_revenue_budget_isfixed
[x] Model RevenueBudget — plan sprzedaży per kanał (SALON/MONTAZ/ECOMMERCE)
[x] Kanały przychodów per lokal: JAG(SALON,MONTAZ), PUL(SALON,MONTAZ) — ECOMMERCE wygaszony 30.11.2026
[x] URL-based tabs: /finance?tab=plan|actuals, /finance/revenue?tab=plan|actuals
[x] Testy jednostkowe: 8 testów (__tests__/unit/actuals.test.ts)
```

**Architektura modułu finansowego:**
| Strona | URL | Zawartość |
|---|---|---|
| Budżet | `/finance` | Zakładki: Plan budżetowy / Wykonanie kosztów |
| Przychody | `/finance/revenue` | Zakładki: Plan sprzedaży / Wykonanie |
| P&L | `/finance/actuals` | KPI karty + wykres + tabela P&L |

---

### M4 — Dashboard KPI ✅ UKOŃCZONE
**Cel:** Właściciel widzi kondycję firmy na jednym ekranie
```
[x] Karta KPI: Przychody rok (plan vs real + %)
[x] Karta KPI: Koszty rok (budżet vs real + %)
[x] Karta KPI: Zysk netto rok
[x] Karta KPI: Bieżący miesiąc (net, przychody, koszty)
[x] Karta KPI: BEP bieżący miesiąc + YTD (próg / osiągnięty / poniżej)
[x] Wykres: Przychody vs Koszty per miesiąc (BarChart)
[x] Tabela: Centra kosztów — plan vs real
[x] Testy BEP: 5 testów (__tests__/unit/finance/breakeven.test.ts)
[x] Traffic-light: zielony / żółty / czerwony per kategoria budżetu
[x] Porównanie rok do roku (bieżący miesiąc vs rok poprzedni)
[x] Odświeżanie danych bez przeładowania strony (router.refresh() co 5 min)
```

---

### M4+ — Zarządzanie kategoriami ✅ (dodane w trakcie M4)
```
[x] API: PUT /api/categories/[id] — zmiana nazwy kategorii (ADMIN only)
[x] API: DELETE /api/categories/[id] — usuwanie kategorii (ADMIN only, ochrona danych)
[x] UI budget-grid: zmiana nazwy kategorii (hover → inline edit, Enter/Escape)
[x] UI budget-grid: usuwanie kategorii (hover → potwierdzenie → 409 przy wpisach)
```

### M4+ — CSS Redesign v1 ✅ (dodane w trakcie M4)
```
[x] globals.css: --wd-off-white #F5F5F5, --card-shadow, zaktualizowane zmienne sidebar
[x] Dashboard: szare tło, białe karty z shadow-sm, rounded-2xl
[x] Budżet: tabela rounded-2xl bg-white shadow-sm
[x] Wykresy: indigo kolor słupków, rounded-2xl kontenery
[x] Sidebar: aktywny element — border-left sand + glass bg
[x] Layout: lg:p-8 dla większych ekranów
```

### UI/UX Redesign "Editorial Finance" ✅ (Sesja 6 — 2026-03-02)
```
[x] Fonty: Plus Jakarta Sans (400/500/600/800) + DM Mono (400/500) — zastąpiły Inter
[x] globals.css: --wd-off-white #F7F6F4, --wd-surface-2, --wd-border, --wd-text-muted
[x] globals.css: utility .num (DM Mono + tabular-nums) i .data-label (11px/700/uppercase)
[x] Dashboard: hero numbers z hierarchią (duże + małe decimal), fmtHero() helper
[x] Dashboard: nagłówek font-extrabold, muted subtitles
[x] Dashboard: kolory wykresu — #2A7D4F (zielony), #B54A20 (ceglasty), piasek
[x] Dashboard: tabela CC — .data-label headers, .num cells, warm colors
[x] budget-grid: kategoría header — sand left-border 2px, --wd-surface-2 bg
[x] budget-grid: wiersze — py-2.5 spacing, alternating bg, .num klasa
[x] actuals-grid: plan cols muted, real cols dark+medium, % col text-sm
[x] actuals-grid: kategoria header — sand left-border, surface-2 bg
[x] sidebar: logo font-weight 800, pt-7 top padding, sekcje 10px/700/0.1em/40%
[x] budget-charts: #2A7D4F bar color, warm grid lines, mono tooltip font
```

---

### M4++ — CSV Import/Export + Automatyzacja ✅ (Sesja 7 — 2026-03-02)
```
[x] GET  /api/export/costs?type=budget|actuals&year&costCenterId → CSV BudgetEntry lub ActualEntry
[x] GET  /api/export/revenue?type=plan|actuals&year&costCenterId → CSV RevenueBudget lub Revenue
[x] POST /api/import/costs — batch upsert kosztów, Zod per-row, lookup subCategoryId po nazwie
[x] POST /api/import/revenue — batch upsert przychodów, walidacja kanałów per lokal
[x] API key auth w import endpoints (X-Api-Key header + IMPORT_API_KEY env) — dla n8n
[x] GET  /api/copy-previous-month?type&year&month&costCenterId → kopiuje dane M-1 do M
[x] csv-costs-panel.tsx — toggle budget/actuals, eksport z filtrami, upload+podgląd+import
[x] csv-revenue-panel.tsx — toggle plan/actuals, analogicznie do kosztów
[x] settings/page.tsx — zastąpiony stub; dwie sekcje CSV (koszty + przychody) + auth check
[x] actuals-grid.tsx — przycisk "Kopiuj M-1" (ADMIN+MANAGER, nie GLOBAL)
[x] budget-grid.tsx — przycisk "Kopiuj M-1" (ADMIN only, nie GLOBAL)
[x] papaparse + @types/papaparse zainstalowane
[x] .env.local — IMPORT_API_KEY (puste = wyłączone; uzupełnij w produkcji)
```
**Format CSV koszty:** rok,miesiac,centrum_kosztow,kategoria,podkategoria,kwota
**Format CSV przychody:** rok,miesiac,centrum_kosztow,kanal,kwota
**n8n webhook:** POST /api/import/costs lub /api/import/revenue + header X-Api-Key

---

### M5 — Alerty i przypomnienia
**Cel:** System informuje o ważnych terminach i przekroczeniach
```
[ ] CRUD przypomnień o płatnościach (ADMIN: nazwa, kwota, dzień miesiąca, lokal)
[ ] Lista nadchodzących płatności na dashboardzie (następne 14 dni)
[ ] Alert przekroczenia budżetu kategorii (konfigurowalny próg %)
[ ] Oznaczenie "wymaga uwagi" na dashboardzie per lokal
[ ] Test: alert pojawia się gdy wykonanie > X% budżetu
```

---

### M6 — HR: Pracownicy ✅ UKOŃCZONE
```
[x] Lista pracowników per lokal (imię, stanowisko, typ umowy, status)
[x] Profil pracownika: dane osobowe + aktywna umowa (zakładki)
[x] Dodawanie / edycja / dezaktywacja pracownika (ADMIN)
[x] Struktura organizacyjna — widok drzewa działów
[x] API: GET/POST /api/hr/employees, GET/PUT/DELETE /api/hr/employees/[id]
[x] API: /api/hr/departments, /api/hr/divisions, /api/hr/positions
[x] Komponenty: employee-avatar.tsx, employee-filters.tsx, employee-select.tsx
[x] Strony: /hr/employees, /hr/employees/[id], /hr/employees/new, /hr/employees/structure
```

---

### M7 — HR: Urlopy i nieobecności ✅ UKOŃCZONE
```
[x] Formularz wniosku urlopowego (EMPLOYEE): typ, daty, note
[x] Lista wniosków z akcją zatwierdź/odrzuć (slide-in panel)
[x] Saldo urlopowe: widok per pracownik + carryover
[x] Widok kalendarza nieobecności (absence-calendar.tsx)
[x] Walidacja: wniosek nie może przekroczyć salda
[x] Typy urlopów: CRUD + kolory + kody (ADMIN)
[x] API: /api/hr/leave-requests (GET/POST + approve/reject/export/pending)
[x] API: /api/hr/leave-types (GET/POST/PUT/DELETE)
[x] API: /api/hr/leave-balances (GET/POST/PUT + carryover)
[x] API: /api/hr/leave/calendar, /api/hr/leave/summary
[x] API: /api/hr/holidays
[x] Strony: /hr/leave, /hr/leave/requests, /hr/leave/types, /hr/leave/balances, /hr/leave/approval
[x] Testy jednostkowe: 28 testów (__tests__/unit/hr/utils.test.ts)
[x] Ręczne zarządzanie saldem: przycisk "Dodaj saldo" + "Edytuj saldo" (ADMIN/MANAGER) na karcie pracownika
```

**Sesja 9 (2026-03-30) — Ręczne zarządzanie saldem urlopowym:**
- `leave-tab-client.tsx` — nowy Client Component zastępujący statyczny `LeaveTab` na karcie pracownika
- Modal obsługuje tryb `add` (typ urlopu + rok + dni) i `edit` (zmiana liczby dni)
- Obsługa błędu 409 (duplikat salda)
- Rozszerzono uprawnienia POST `/api/hr/leave-balances` i PATCH `/api/hr/leave-balances/[id]` do MANAGER
- **Fix:** `leave-requests-view.tsx` — przekazanie `isAdmin={isAdminOrManager}` do `LeaveRequestForm`; ADMIN bez rekordu pracownika widział pusty modal (brak formularza) — naprawiono

---

### M8 — HR: Czas pracy i nadgodziny ✅ UKOŃCZONE
```
[x] Rejestracja czasu pracy: clock-in / clock-out / przerwy
[x] Grafik pracy + kopiowanie szablonu grafiku
[x] Okresy rozliczeniowe: CRUD + zamykanie okresu
[x] Widok nadgodzin + wnioski nadgodzin (approve/reject)
[x] Raporty: attendance, overtime, timecard, plan-vs-actual, projects, PDF miesięczny
[x] API: /api/hr/time-tracking (GET/POST + approve/reject + bulk + weekly)
[x] API: /api/hr/time-tracking/clock-in, /clock-out, /break/start, /break/end, /current
[x] API: /api/hr/overtime-requests (GET/POST + approve/reject)
[x] API: /api/hr/billing-periods (GET/POST/PUT/DELETE + close)
[x] API: /api/hr/schedules (GET/POST + copy + template)
[x] API: /api/hr/reports (attendance/overtime/timecard/plan-vs-actual/projects/export)
[x] Strony: /hr/time-tracking, /hr/time-tracking/clock, /hr/time-tracking/schedule
[x]         /hr/time-tracking/overtime, /hr/time-tracking/periods, /hr/time-tracking/reports
[x] HR Sidebar z wszystkimi linkami (hr-sidebar.tsx)
```

**Sesja 13 (2026-07-02) — HR privacy hardening i domknięcie M6-M8:**
- Centralna polityka dostępu HR: `src/lib/hr/access.ts`.
- ADMIN widzi pełne dane HR, w tym umowy, historię wynagrodzeń i relacje poufne.
- MANAGER widzi wyłącznie pracowników, urlopy, nadgodziny, grafiki i raporty z własnego oddziału; brak podpiętego profilu pracownika nie daje fallbacku do pełnej firmy.
- EMPLOYEE widzi tylko własny profil, własne wnioski, własny czas pracy i nie ma dostępu do danych płacowych innych osób.
- Stare placeholdery `/hr`, `/hr/leaves`, `/hr/timesheets` przekierowują do aktywnych modułów.
- Ręczny flow miesięczny jest domknięty: CSV dla karty czasu, obecności, nadgodzin, plan-vs-actual, projektów oraz PDF miesięczny.
- Automatyczny cron/e-mail do kadrowej oraz sejf dokumentów pracowniczych są świadomie poza M6-M8; wymagają osobnego modelu storage, retencji i audytu dostępu.
- Testy regresyjne HR: `__tests__/unit/hr/access.test.ts`, `employees-access-route.test.ts`, `operational-access.test.ts`, `reports-access.test.ts`, `legacy-routes.test.ts`.

---

### M9 — Migracja danych historycznych
```
[ ] Parser CSV/XLSX dla danych 2025 (koszty + przychody)
[ ] Dry-run import z podglądem przed zapisem
[ ] Import wyników rocznych 2023/2024 jako agregat (YoY)
[ ] Weryfikacja: dashboard pokazuje dane historyczne poprawnie
```

---

### M10 — Operacje / Playbook ✅ MVP START
**Cel:** Delegowalne procedury i checklisty wykonania dla powtarzalnych procesów firmy. Pierwszy moduł: Finanse → Koniec miesiąca.
```
[x] Nowy dział sidebar: Operacje
[x] Strony: /operations, /operations/procedures, /operations/templates, /operations/runs
[x] Szczegół wykonania: /operations/runs/[id] — checklist + how-to split view
[x] API: GET/POST /api/operations/runs
[x] API: GET /api/operations/runs/[id]
[x] API: PATCH /api/operations/runs/[id]/items/[itemId]
[x] API: GET /api/operations/templates i /api/operations/templates/[id]
[x] Prisma: OperationArea, OperationModule, ChecklistTemplate, ChecklistTemplateItem, ChecklistRun, ChecklistRunItem
[x] Seed: Finanse → Koniec miesiąca → Księgowość - koniec miesiąca (13 zadań)
[x] Reuse Encyklopedii: Article.type=procedure + ArticleViewer dla instrukcji how-to
[x] Testy unit: operations/run-factory.test.ts
```
**Decyzja produktowa:** Encyklopedia (`/knowledge`) zostaje ogólną bazą wiedzy. Operacje są osobnym działem do wykonywalnych procedur: szablonów i konkretnych wykonań miesięcznych/procesowych.

---

### Konta użytkowników — mechanika logowania i haseł ✅ (Sesja 12 — 2026-07-01)
**Cel:** Logowanie po loginie zamiast e-maila, hasła tymczasowe przy tworzeniu/resecie konta i wymuszona zmiana hasła przy pierwszym logowaniu.
```
[x] Logowanie EMAIL → USERNAME: LoginSchema (username + password), lookup po username w src/lib/auth.ts
[x] Fallback dla starych kont: dopasowanie po znormalizowanej części lokalnej e-maila + backfill username przy pierwszym logowaniu
[x] Nowe pola User: username String? @unique, mustChangePassword Boolean @default(false), passwordChangedAt DateTime?
[x] Hasła tymczasowe: 12-znakowe, crypto.randomInt — generateTemporaryPassword (src/lib/accounts/security.ts)
[x] ADMIN tworząc konto lub resetując hasło dostaje jednorazowe hasło pokazane w UI; konto z mustChangePassword: true; API nigdy nie zwraca passwordHash
[x] Wymuszona zmiana hasła: middleware src/proxy.ts przekierowuje na /change-password (403 dla /api/*) — deny-list matcher obejmuje wszystkie trasy dashboardu
[x] (dashboard)/layout.tsx również przekierowuje przy mustChangePassword
[x] Flow zmiany hasła: strona /change-password, formularz, API /api/account/change-password (waliduje bieżące hasło, blokuje ponowne użycie, czyści mustChangePassword, ustawia passwordChangedAt)
[x] Zarządzanie kontami (ADMIN): tworzenie z hasłem tymczasowym + reset hasła w /settings/users
[x] Fix: legacy login dla e-maili z kropką (jan.kowalski@… → jankowalski) — porównanie po znormalizowanej części lokalnej e-maila
[x] Testy jednostkowe: __tests__/unit/accounts/account-security.test.ts, __tests__/unit/accounts/auth-validation.test.ts
```
**Nowe pliki:** `src/lib/accounts/policy.ts` (normalizeUsername, normalizeEmailLocalPart, isStrongPassword), `src/lib/accounts/security.ts` (generateTemporaryPassword).

**Aktualizacje:** `src/lib/validations/auth.ts` (LoginSchema, ChangePasswordSchema), `src/lib/auth.ts`, `src/proxy.ts`, `src/app/api/users/route.ts`, `src/app/api/users/[id]/route.ts`, `src/app/api/users/[id]/reset-password/route.ts`, `src/components/settings/users-management.tsx`, `src/app/(dashboard)/settings/users/page.tsx`, `src/app/(dashboard)/layout.tsx`.

**Nowe strony/komponenty:** `src/app/(auth)/change-password/page.tsx`, `src/components/shared/change-password-form.tsx`, `src/app/api/account/change-password/route.ts`.

**Workspace/branche (praca równoległa):**
- `/Users/piotr/projekty/walldecor-app` → `feature/company-health-finance` → workspace mechaniki kont (ta sesja).
- `/Users/piotr/projekty/walldecor-app-ksef` (git worktree) → `feature/ksef-inbox` → workspace KSeF / kontrola kosztów (agent „Codex").
- Oba branche mają wspólny commit bazowy `a66ecf2` (mieszany WIP) i rozchodzą się do przodu; scalenie później.

---

## Następna sesja

**HR — wynagrodzenia (22.09.2026):** decyzja o commit/push gałęzi `monthly-salary-settlement`. Następnie etap 2 („Moje wynagrodzenia”) i etap 3 (koszty do finansów/Break-even) według kontraktu w `docs/plans/2026-09-22-payroll-data-contract.md`. Otwarte decyzje: czy pracownik widzi pełny koszt pracodawcy, alokacja kosztu pracowników GLOBAL, los starego `SalaryHistory`.

**Finanse (10.09.2026):** commit/push gałęzi zatwierdzony przez właściciela. Wdrożenie i aktywacja kas to osobne kroki wymagające decyzji, kopii bazy, odczytu po migracji i potwierdzenia danych startowych. Historyczny backlog poniżej pozostaje poza tym zakresem.

### Historyczny backlog: Operacje — edytor szablonów

> Sesja 13 (2026-07-02): domknięcie HR M6-M8 po testach prywatności i dostępów.
>
> **Co jest następne (HR):**
> - Osobny moduł dokumentów pracowniczych: storage, szyfrowanie/retencja, role, audyt pobrań.
> - Automatyzacja raportów miesięcznych do kadrowej: harmonogram, odbiorcy, retry, log wysyłek.
> - Panel uprawnień do treści operacyjnych: widoczność procedur/szablonów/wykonań per użytkownik.
>
> Sesja 12 (2026-07-01): mechanika kont użytkowników (login, hasła tymczasowe, wymuszona zmiana hasła).
>
> **Co jest następne (konta):**
> - Uruchomić `npm run test:e2e` na żywo dla scenariusza wymuszonej zmiany hasła (login → redirect /change-password → zmiana → dostęp do dashboardu).
> - Później: scalić branch `feature/ksef-inbox` (workspace KSeF z worktree `walldecor-app-ksef`) do wspólnej linii.
>
> Sesja 11 (2026-05-18): dodano MVP działu Operacje / Playbook.
>
> **Co jest następne (Operacje):**
> - Edytor szablonów checklist w UI.
> - Dodawanie/edycja zadań i podpinanie procedur z Encyklopedii.
> - Przypisywanie domyślnych właścicieli zadań.
> - Filtry wykonania po module/statusie/miesiącu.
>
> Testy: `npm test` → 83 passed. Build: `npm run build` → OK.

```
1. CRUD przypomnień o płatnościach (ADMIN: nazwa, kwota, dzień miesiąca, lokal)
2. Lista nadchodzących płatności na dashboardzie (następne 14 dni)
3. Alert przekroczenia budżetu kategorii (konfigurowalny próg %)
```

---

## Kluczowe pliki projektu

### API — Finanse
| Endpoint | Metoda | Opis | Role |
|---|---|---|---|
| /api/budget | GET, POST | Plan budżetowy | GET: wszyscy; POST: ADMIN |
| /api/actuals | GET, POST | Wykonanie kosztów | ADMIN, MANAGER |
| /api/revenue | GET, POST | Przychody rzeczywiste | ADMIN, MANAGER |
| /api/revenue-budget | GET, POST | Plan przychodów | ADMIN |
| /api/subcategories | POST | Dodaj podkategorię | ADMIN, MANAGER |
| /api/subcategories/[id] | PUT, DELETE | Rename/delete podkat. | ADMIN, MANAGER |
| /api/categories/[id] | PUT, DELETE | Rename/delete kategorii | ADMIN |

### API — HR
| Endpoint | Metoda | Opis |
|---|---|---|
| /api/hr/employees | GET, POST | Lista/tworzenie pracowników |
| /api/hr/employees/[id] | GET, PUT, DELETE | Profil pracownika |
| /api/hr/departments, /divisions, /positions | GET, POST, PUT, DELETE | Struktura org |
| /api/hr/leave-requests | GET, POST | Wnioski urlopowe |
| /api/hr/leave-requests/[id]/approve | POST | Zatwierdzenie wniosku |
| /api/hr/leave-requests/[id]/reject | POST | Odrzucenie wniosku |
| /api/hr/leave-types | GET, POST, PUT, DELETE | Typy urlopów |
| /api/hr/leave-balances | GET, POST, PUT | Salda urlopowe |
| /api/hr/leave-balances/carryover | POST | Przeniesienie salda na nowy rok |
| /api/hr/leave/calendar | GET | Kalendarz nieobecności |
| /api/hr/holidays | GET, POST | Święta/dni wolne |
| /api/hr/time-tracking | GET, POST | Rejestracja czasu pracy |
| /api/hr/time-tracking/clock-in | POST | Rozpoczęcie pracy |
| /api/hr/time-tracking/clock-out | POST | Zakończenie pracy |
| /api/hr/time-tracking/break/start, /end | POST | Przerwy |
| /api/hr/time-tracking/current | GET | Bieżący wpis czasu |
| /api/hr/overtime-requests | GET, POST + approve/reject | Wnioski nadgodzin |
| /api/hr/billing-periods | GET, POST, PUT, DELETE + close | Okresy rozliczeniowe |
| /api/hr/schedules | GET, POST + copy + template | Grafiki pracy |
| /api/hr/reports/* | GET | Raporty: attendance/overtime/timecard/plan-vs-actual |

### API — Operacje
| Endpoint | Metoda | Opis | Role |
|---|---|---|---|
| /api/operations/templates | GET | Lista szablonów checklist | zalogowani |
| /api/operations/templates/[id] | GET | Szczegóły szablonu | zalogowani |
| /api/operations/runs | GET, POST | Lista wykonań / start miesiąca (kopia z poprzedniego wykonania, 409 przy duplikacie) | GET: zalogowani; POST: ADMIN, MANAGER |
| /api/operations/runs/[id] | GET, PATCH | Szczegóły wykonania / zmiana okresu i statusu (open ↔ closed, bez blokady) | GET: ADMIN/MANAGER całość, EMPLOYEE własne zadania; PATCH: ADMIN, MANAGER |
| /api/operations/runs/[id]/items | POST | Dodanie zadania do otwartego wykonania | ADMIN, MANAGER |
| /api/operations/runs/[id]/items/[itemId] | PATCH, DELETE | Status i notatka zadania (ADMIN/MANAGER lub właściciel); tytuł, opis, procedura, `recurring` i usunięcie tylko ADMIN/MANAGER; zamknięte wykonanie → 409 | j.w. |
| /api/operations/runs/[id]/items/order | PUT | Nowa kolejność zadań (lista id) | ADMIN, MANAGER |

### API — Konta użytkowników
| Endpoint | Metoda | Opis | Role |
|---|---|---|---|
| /api/users | GET, POST | Lista kont / tworzenie konta z hasłem tymczasowym | ADMIN |
| /api/users/[id] | PUT, DELETE | Edycja / blokowanie konta (nigdy nie zwraca passwordHash) | ADMIN |
| /api/users/[id]/reset-password | POST | Reset hasła → jednorazowe hasło tymczasowe + mustChangePassword | ADMIN |
| /api/account/change-password | POST | Zmiana własnego hasła (waliduje bieżące, blokuje reuse, czyści mustChangePassword) | zalogowani |

### Komponenty — Konta użytkowników
| Plik | Opis |
|---|---|
| src/lib/accounts/policy.ts | normalizeUsername, normalizeEmailLocalPart, isStrongPassword |
| src/lib/accounts/security.ts | generateTemporaryPassword (12 znaków, crypto.randomInt) |
| src/lib/auth.ts | NextAuth: logowanie po username + fallback dla starych kont |
| src/proxy.ts | Middleware: wymuszona zmiana hasła (redirect /change-password, 403 dla API) |
| src/components/settings/users-management.tsx | Zarządzanie kontami: tworzenie + reset hasła (ADMIN) |
| src/components/shared/change-password-form.tsx | Formularz zmiany hasła |

### Komponenty — Finanse
| Plik | Opis |
|---|---|
| src/components/shared/budget-grid.tsx | Siatka budżetu + zarządzanie kategoriami/podkategoriami |
| src/components/shared/actuals-grid.tsx | Siatka wykonania (plan vs real) |
| src/components/shared/revenue-plan-grid.tsx | Plan przychodów per kanał |
| src/components/shared/revenue-actuals-grid.tsx | Wykonanie przychodów |
| src/components/shared/pnl-view.tsx | P&L: KPI + wykres + tabela |
| src/components/shared/dashboard-view.tsx | Dashboard: 5x KPI + wykres + tabela CC |
| src/lib/bep.ts | calcBep() — formuła Break-Even Point |

### Komponenty — HR
| Plik | Opis |
|---|---|
| src/components/hr/hr-sidebar.tsx | Nawigacja HR z grupami (Czas pracy, Urlopy) |
| src/components/hr/employees/employee-avatar.tsx | Avatar + inicjały pracownika |
| src/components/hr/employees/employee-filters.tsx | Filtry listy pracowników |
| src/components/hr/employees/employee-select.tsx | Dropdown wyboru pracownika |
| src/components/hr/leave/approval-list.tsx | Lista wniosków + slide-in panel szczegółów |
| src/components/hr/leave/leave-balance-card.tsx | Karta salda urlopowego |
| src/components/hr/leave/leave-request-form.tsx | Formularz wniosku urlopowego |
| src/components/hr/leave/leave-requests-view.tsx | Widok listy wniosków |
| src/components/hr/leave/absence-calendar.tsx | Kalendarz nieobecności |
| src/components/hr/employees/leave-tab-client.tsx | Zakładka saldo urlopowe na karcie pracownika — dodaj/edytuj saldo (ADMIN/MANAGER) |

### Komponenty — Operacje
| Plik | Opis |
|---|---|
| src/components/operations/run-detail-client.tsx | Split view wykonania: checklist + instrukcja how-to |
| src/components/operations/runs-list.tsx | Lista wykonań z postępem i blokerami |
| src/components/operations/templates-list.tsx | Lista szablonów checklist |
| src/components/operations/start-run-button.tsx | Przycisk „Uruchom zamknięcie miesiąca” z wyborem miesiąca (domyślnie POPRZEDNI miesiąc); startuje przez `useStartRun`, przy 409 przekierowuje do istniejącego wykonania |
| src/components/operations/use-start-run.ts | Hook startu miesiąca: POST `/api/operations/runs`, przekierowanie do nowego wykonania; 409 (duplikat miesiąca) otwiera istniejące wykonanie |
| src/components/operations/start-month-banner.tsx | Baner „<miesiąc> nie ma jeszcze zamknięcia” z przyciskiem startu (na liście wykonań) |
| src/components/operations/run-task-list.tsx | Lista zadań wykonania: pole „Gotowe”, przeciąganie (dnd-kit), menu wiersza (edytuj / usuń) |
| src/components/operations/run-task-form.tsx | Formularz dodawania / edycji zadania: tytuł, opis, procedura, „Powtarzaj co miesiąc” |
| src/components/operations/run-status-button.tsx | Przycisk „Zamknij miesiąc” / „Otwórz ponownie” (PATCH statusu wykonania) |
| src/lib/operations/run-factory.ts | Tworzenie pozycji wykonania z szablonu + liczenie postępu |
| src/lib/operations/run-service.ts | Operacje na wykonaniu w transakcji: start miesiąca (kopia zadań z poprzedniego wykonania), dodawanie / usuwanie / kolejność zadań, strażnicy (wykonanie otwarte, procedura istnieje), błędy `RunServiceError` |
| src/lib/operations/run-http.ts | Mapowanie `RunServiceError` na odpowiedź HTTP (404 / 400 / 409, z `runId` przy duplikacie miesiąca) |
| src/lib/operations/queries.ts | Query helpery dla modułów, szablonów i wykonań |

---

## Przyszłe funkcje (v2+)

### Hierarchiczne podkategorie (drzewo)
**Pomysł:** Podkategorie mogą mieć podkategorie (max 1 poziom zagnieżdżenia). Rodzic zawsze pokazuje sumę dzieci — nie można wpisywać wartości bezpośrednio do rodzica.

**Przypadek użycia:** W widoku GLOBAL zamiast "Prąd PUL" i "Prąd JAG" jako osobnych wierszy — jeden wiersz "Prąd" z rozwinięciem na salony.

**Wymagana zmiana schematu:**
```prisma
model SubCategory {
  parentId  String?
  parent    SubCategory?  @relation("SubCategoryTree", fields: [parentId], references: [id])
  children  SubCategory[] @relation("SubCategoryTree")
}
```

**Reguła biznesowa (ustalona):** Rodzic = suma dzieci, zawsze. Rodzic bez dzieci = leaf (można wpisywać bezpośrednio). Rodzic z dziećmi = czysta suma (edycja zablokowana).

**Złożoność:** Wysoka — refactor grida, rekurencyjne zapytania, DnD w kontekście drzewa.
**Priorytet:** Po ustabilizowaniu MVP (M5-M8).

---

## Otwarte decyzje

| Temat | Pytanie | Priorytet |
|---|---|---|
| Break-even — GLOBAL | Czy GLOBAL wchodzi do BEP per lokal i w jakiej proporcji? | M4 |
| Traffic-light progi | Przy jakim % wykonania: żółty alert? czerwony? | M4 |
| Import Excel 2025 | Czy plik Excel ma stałą strukturę kolumn? | M9 |

---

## Środowisko

```
Serwer:    VPS OVH, Ubuntu
Lokalnie:  /Users/piotr/Documents/Claude/walldecor-app/
Node.js:   /opt/homebrew/bin/node (v25.6.1)
Prisma:    5.22 + SQLite
```
