# Budowanie WallDecor-App poza VPS

Workflow: `.github/workflows/build-image.yml`.

GitHub Actions buduje obraz na maszynie GitHuba, korzystając z istniejącego
Dockerfile (łącznie z kontrolą typów i produkcyjnym buildem Next.js).
Docelowa platforma obrazu: `linux/amd64`.

## Co uruchamia workflow

- Pull request do `main`: pełny build bez publikacji obrazu i bez dostępu do
  poświadczeń rejestru.
- Push/merge do `main`: build i publikacja obrazu w GHCR.
- Ręczne `Run workflow`: na `main` publikuje obraz; na innej gałęzi tylko sprawdza
  build.

Workflow nie zawiera tokena Coolify, webhooka wdrożeniowego ani joba deploymentu.
Sukces budowania nie jest zgodą na wdrożenie.

## Wersje i zgoda na produkcję

Repozytorium obrazów: `ghcr.io/peterlesniewski-lang/walldecor-app`.
Każdy run publikuje osobny tag:
`sha-<pełny commit>-run-<run ID>-<próba>`.
Nie publikujemy ruchomych tagów `latest` ani `main`.

Podsumowanie runa zawiera tag, commit i digest `sha256`. Operator przedstawia
użytkownikowi dokładny digest i wynik sprawdzeń. Dopiero wyraźna zgoda użytkownika
pozwala zmienić uruchomioną wersję aplikacji.

## Coolify — konfiguracja istniejącego zasobu

- Kontekst: `wallvps`, `https://coolify.walldecor.pl`.
- Team: `Root Team`.
- Serwer: `tgso04og4wcwk0oc0o84s8gw` (`localhost`, VPS `51.83.197.9`).
- Projekt: `gws8gs8wg480wkww8k00cwgo` (`My first project`).
- Środowisko: `bckogwk400o8kg8ks08cs8c4` (`production`).
- Aplikacja: `pwc0sk0w8cw8k8wkgwokgogk` (`WallDecor-App`).
- Domena: `https://app.walldecor.pl`, port kontenera `3000`.
- Auto Deploy: wyłączony; Preview Deployments: wyłączone.

Coolify beta.463 nie obsługuje zmiany istniejącego zasobu na `dockerimage` przez
API aktualizacji. Zachowujemy build pack `dockerfile`, ale plik wdrożeniowy to
`/Dockerfile.coolify`. Ten plik zawiera wyłącznie `ARG` i `FROM`: pobiera gotowy
obraz, zachowując jego USER, ENTRYPOINT i HEALTHCHECK. Na VPS nie ma `npm ci`,
kompilacji Next.js ani kontroli typów; Docker tworzy tylko lokalne odwołanie do
gotowego obrazu.

Referencję konkretnego zatwierdzonego obrazu ustawiamy w Coolify jako zmienną
`WALLDECOR_APPROVED_IMAGE=ghcr.io/peterlesniewski-lang/walldecor-app@sha256:<digest>`,
dostępną tylko podczas builda. `Use Build Secrets` musi być wyłączone, aby Coolify
przekazało referencję przez zwykły `--build-arg`. `Inject Build Args to Dockerfile`
pozostawić wyłączone: globalny ARG już znajduje się przed FROM w pliku.
Bez tej zmiennej wdrożenie celowo się nie powiedzie; nie ma domyślnego
obrazu ani automatycznego powrotu do kompilacji na VPS.

Przed pierwszym wdrożeniem trzeba potwierdzić dostęp VPS do GHCR. Samo uzupełnienie
pól Docker Registry przy oryginalnym Dockerfile nie przenosi budowania poza VPS.
Nie tworzyć zastępczej aplikacji z tą samą domeną ani nowego wolumenu SQLite.
Zachować wszystkie obecne wolumeny, sekrety runtime, alias sieciowy i zadania.

Widoczność pakietu należy jawnie sprawdzić po pierwszej publikacji: GitHub może
odziedziczyć publiczny dostęp z repozytorium źródłowego. Pakiet `walldecor-app`
został ustawiony jako prywatny, a Inherit access from source repository wyłączone.
Zachowano dostęp workflow repozytorium do publikacji. Anonimowe pobieranie
jest odrzucane. VPS potrzebuje istniejącego logowania do GHCR lub dedykowanego
tokena tylko do odczytu pakietu. Nie wpisywać
tokenów do repozytorium, workflow, argumentów poleceń ani raportów.

14.10.2026 potwierdzono logowanie Docker na VPS dedykowanym tokenem wyłącznie
`read:packages` oraz pobranie obrazu
`sha256:fde830f308b7018137ccc12bf4094b660eb40d96888e6232cc855c5660a0cb9b`
w architekturze `linux/amd64`. Token wygasa 12.01.2027; przed kolejnym pobraniem
po tej dacie trzeba odnowić dostęp do GHCR. Produkcja pozostała na commicie
`1c55b01800ed5302f662dc785aaf42f2d3b47d36`, a `WALLDECOR_APPROVED_IMAGE`
nie została ustawiona. Samo pobranie obrazu nie uruchamia aplikacji ani migracji.

## Pierwsze wdrożenie — wykonane 26.10.2026

Zatwierdzony digest `sha256:672f6efb8d66754c86ad86b53f15599ca42e90f12b8378083618a41e8b77ec31`
(commit `64ab504`, run `40350166671`, PR #31). Migracja próbna na kopii bazy nowym obrazem
z wolumenem tylko do odczytu: 49 → 55 migracji, integrity ok. Backup przed zmianą:
`/data/backups/walldecor-before-acceptance-20261026-1547.db`; entrypoint zrobił drugi
(`walldecor-20261026-160159-1.db`). Zmienna `WALLDECOR_APPROVED_IMAGE` utworzona przez API
(`POST /applications/{uuid}/envs` przyjmuje tylko key/value/is_preview/is_literal/is_multiline/
is_shown_once; Coolify beta.463 sam ustawił `is_buildtime=true`). Deploy 22 s, rolling update,
kontener `pwc0sk0w8cw8k8wkgwokgogk-160139262557`, `running:healthy`. Warstwy obrazu
uruchomionego kontenera identyczne z obrazem GHCR (różni się tylko lokalny image ID przez
etykiety Coolify). Terminal Coolify (`/terminal`, serwer `localhost`) działa jako root i
zastępuje brak endpointu `execute` w API.

## Rejestr wdrożeń produkcyjnych

Jedna lista tego, co działa na `app.walldecor.pl`. Aplikację zmieniamy z wielu modułów
naraz, więc po **każdym** wdrożeniu dopisujemy wiersz (najnowszy na górze): data,
PR-y, commit, pełny digest, migracje i wynik weryfikacji. Aktualny stan produkcji
= najwyższy wiersz.

| Data (CEST) | Moduł / PR | Commit | Digest obrazu | Migracje | Weryfikacja |
|---|---|---|---|---|---|
| 30.12.2026 23:58 (CET) | Finanse: faktury z KSeF z terminem płatności jako „Do zapłaty” zamiast „Płatność nieustalona”, brak terminu nie zamyka faktury (#84) | 3d6698dc99c3aae13773bba588382a0c685e226e | sha256:09c69fa66a9450033a139f247bd3b52fcea910848d33a7fc3614f4746d8af916 (run 52855760617) | Bez zmian, 72 migracje. Zweryfikowana kopia /data/backups/walldecor-20261230-225825-1.db | Coolify ygymepfawwbu7nsgre77ojgv finished, running:healthy. W logu startu kopia bazy i „No pending migrations to apply”. 20 skrótów z logu wdrożenia występuje w logu runa 52855760617. Health i login 200, /finance/ksef bez sesji 307 do logowania. Statusów po synchronizacji KSeF i widoków po zalogowaniu NIE sprawdzano na produkcji; faktury zapisane jako UNKNOWN poprawia dopiero pierwsza synchronizacja. Bez porównania .Image kontenera. Wdrożenie na polecenie właściciela z 30.12. Obraz do cofnięcia sha256:1d8ad40ca47825adefbda6d5118d34a3263fae4db033a36dfb462d78e2396847; bez zmian w bazie, cofnięcie nie wymaga niczego poza zmianą obrazu (statusy poprawione synchronizacją zostaną). |
| 30.12.2026 21:12 (CET) | Finanse: rozliczenia dostawców, etap 2 — płatności częściowe, korekta na poczet faktury, pasek przelewu i historia rozliczeń na karcie dostawcy (#83) | 54923885cbed3aff2aeaf790fe58795b40351895 | sha256:1d8ad40ca47825adefbda6d5118d34a3263fae4db033a36dfb462d78e2396847 (run 52828555966) | 71 → 72, 20261230200000_invoice_settlements (tabela InvoiceSettlement, KsefInvoice.settledAmount, przeniesienie płatności z paidFromAccountId). Zweryfikowana kopia /data/backups/walldecor-20261230-201229-1.db | Coolify g4by21kvycrvlajvfm1kpe1b finished (ok. 1 min), running:healthy. W logu startu kopia bazy, zastosowana migracja, która istnieje tylko w tym obrazie, i brak błędów. Health i login 200. Widoków po zalogowaniu (karta dostawcy z panelem „Rozlicz”, kwoty pozostałe na pulpicie i w skrzynce) NIE sprawdzano na produkcji, tylko lokalnie na próbnej bazie. Nie sprawdzono, ile płatności migracja przeniosła na produkcji (brak dostępu do bazy z API). Bez próbnej migracji na kopii i bez porównania .Image kontenera. Pierwsza próba CI padła na niestabilnym teście formularza klienta Montaży, poprawionym w tym samym PR. Wdrożenie na polecenie właściciela z 30.12 („scal i wdróż po testach”). Obraz do cofnięcia sha256:53db341dbfab72dc78aa736969b1d8b71996d4436628d1c8d01cfcf175be242b: działa na zmienionej bazie, ale nie zna rozliczeń — cofnięcie płatności nie zwróci wtedy pieniędzy na konto, a kwoty pozostałe wrócą do pełnych kwot dokumentów. |
| 30.12.2026 19:09 (CET) | Pulpit: saldo z banku jako punkt odniesienia; Finanse: karty dostawców, etap 1 (podgląd), wyszukiwanie w skrzynce KSeF z adresu (#82) | 86f835eb9866d6584003929b3556ec9ab3e33244 | sha256:53db341dbfab72dc78aa736969b1d8b71996d4436628d1c8d01cfcf175be242b (run 52807162133) | Bez zmian, 71 migracji. Zweryfikowana kopia /data/backups/walldecor-20261230-180855-1.db | Coolify zqbq4sud076yywdk6nihdvca finished (ok. 1 min), running:healthy. W logu startu kopia bazy i „No pending migrations to apply”, bez błędów. 20 warstw pobranych na VPS występuje w logu runa 52807162133 i nie występuje w logu poprzedniego runa 52738143730. Health i login 200, /finance/suppliers bez sesji 307 do logowania. Widoków po zalogowaniu (nota o saldzie z banku, lista i karta dostawcy) NIE sprawdzano na produkcji, tylko lokalnie na próbnej bazie. Bez porównania .Image kontenera. Wdrożenie na polecenie właściciela z 30.12 („scal i wdróż po testach”). Obraz do cofnięcia sha256:c9c42b5bb84ceb00920f6eab2cec34d7a976b228a0cb26ea1b458aff8dbea074; bez zmian w bazie, cofnięcie nie wymaga niczego poza zmianą obrazu. |
| 30.12.2026 12:38 (CET) | Skrzynka KSeF: numer KSeF i identyfikator zbiorczy w tytule przelewu, płatność faktury pomniejsza saldo konta, nazwy kont, ignorowane poza zobowiązaniami, wyjątek od reguły dostawcy (#80) | 5fdaed821e8a982640ef7a3fc7591be6159bd099 | sha256:c9c42b5bb84ceb00920f6eab2cec34d7a976b228a0cb26ea1b458aff8dbea074 (run 52738143730, próba 2) | 70 → 71, 20261229120000_invoice_payment_account. Zweryfikowana kopia /data/backups/walldecor-20261230-113800-1.db | Coolify utfe4jfh3lf5gg7m4kdpfk1h finished (ok. 1 min), running:healthy. W logu startu kopia bazy, zastosowana migracja, która istnieje tylko w tym obrazie, i brak błędów. Health i login 200, /finance/ksef bez sesji 307 do logowania. Widoków po zalogowaniu (pole „Płatność z konta”, zmiana nazwy konta, wyszarzone faktury ignorowane) NIE sprawdzano na produkcji, tylko lokalnie na próbnej bazie. Identyfikator zbiorczy nie był wywołany na prawdziwym KSeF. Bez porównania .Image kontenera i bez próbnej migracji na kopii (cztery opcjonalne kolumny). Pierwsza próba runa padła na niestabilnym teście adresu filtra, poprawionym w #81. Wdrożenie na polecenie właściciela z 30.12 („scal i wdróż po testach”). Obraz do cofnięcia sha256:3a9f704cdde6b2d5d376618dc1b4413da1845a7944625602aebfdc3510a4fbe6; nowe kolumny są opcjonalne, więc poprzedni obraz działa na zmienionej bazie, ale nie zwróci na konto płatności zapisanych nową wersją. |
| 13.12.2026 09:50 (CET) | Montaże, formularz kafelkowy, kreator, ustalenia, karta ekipy, poradnik i szyfrowane zdjęcia | df2e58b016ff068ca48ab14262223e74c37cf086 | sha256:3a9f704cdde6b2d5d376618dc1b4413da1845a7944625602aebfdc3510a4fbe6 (run 49045514009) | Bez zmian, 70 migracji. Zweryfikowana kopia /data/backups/walldecor-20261213-085043-1.db | Coolify elhth4lm4pkyn99pv81nnxe0 finished, running:healthy. Zgodne skróty manifestu linux/amd64 i konfiguracji w logach. Bez bezpośredniego porównania .Image kontenera. Potwierdzono INSTALLATION_PHOTO_STORAGE=encrypted-volume w ustawieniach uruchomieniowych. Health, login, poradnik, 7 ilustracji i PDF 200, zgodny SHA-256 PDF. Rejestr, nowa karta, ustalenia i katalog bez sesji 307 do logowania. Widoki po zalogowaniu i zapis zdjęć sprawdzone lokalnie. Cofnięcie przez sha256:5ad9b6171db6aec92e5650893cf30fcfea0f0b96e648caceae892398ce074d7c z zachowaniem /data i klucza. Poprzednia wersja nie obsługuje zaszyfrowanych zdjęć. |
| 13.12.2026 00:14 (CET) | Biblioteka i Wypożyczenia — koszyk, regały, terminy egzemplarzy, przypomnienia i notatki | 0d5cf8ce2e824c238dd119ac3809ec52359bb38e | sha256:5ad9b6171db6aec92e5650893cf30fcfea0f0b96e648caceae892398ce074d7c (run 49037306580) | Zweryfikowana kopia /data/backups/walldecor-20261212-231446-1.db. Zastosowano 20261212120000_library_shelf_and_contacts (70 migracji) | Coolify htyeg6ikfxywz8foosyfguwr finished, running:healthy. Zgodny config SHA w logach budowy i wdrożenia. Bez bezpośredniego porównania .Image kontenera. Health i login HTTP 200, anonimowe wejście do obu modułów HTTP 307. Logowanie przez Google dla sprawdzanego konta zwróciło AccessDenied. Scenariusze po zalogowaniu sprawdzone lokalnie. Obraz do cofnięcia `sha256:06fd63f35124c7e2e0fe9dd10c1f8beda834a05e87438928b9a99679e7194b8c`. |
| 11.12.2026 18:15 (CET) | HR: „Moje godziny” dla umowy zlecenie, etap 2, oraz naprawa powiązania konta z kartą pracownika (PR #78) | 2964cf38f42765ae258a730d2b1c3aeae3f78176 | sha256:06fd63f35124c7e2e0fe9dd10c1f8beda834a05e87438928b9a99679e7194b8c (run 48556293097) | Bez zmian, 69 migracji. Kopia /data/backups/walldecor-20261211-171525-1.db zweryfikowana przy starcie kontenera | Coolify 8rqidphnnedfvaetvmxmsnnb finished, running:healthy. Health 200, /login 200. Warstwa aplikacji pobrana na VPS (sha256:697b88b9…de77) występuje w logu runa 48556293097 i nie występuje w runie 48349425947. Widoków po zalogowaniu („Moje godziny” osoby na UZ, zegar, powiadomienia urlopowe) NIE sprawdzano na produkcji. Nie porównano config ID obrazu z `.Image` kontenera (brak dostępu do Dockera na VPS z tej sesji). Wdrożenie na polecenie właściciela z 11.12. Obraz do cofnięcia: sha256:3d6729b218a0ff26ef183962c0bfd144259355c111ee15db4a64461a1e6c0417 |
| 09.12.2026 17:45 (CET) | Biblioteka, potwierdzanie pojedyncze i grupowe, powrót z filtrami, ważność i koszt | 9ecae460d001bb4ebefa80b3db5dd65e0ee23305 | sha256:3d6729b218a0ff26ef183962c0bfd144259355c111ee15db4a64461a1e6c0417 (run 48349425947) | Migracja 20261209160000_library_terms, 69 migracji. Zweryfikowana kopia /data/backups/walldecor-20261209-164445-1.db | Coolify ituog66p9ioeje3ster2wzsm finished, running:healthy. Health 200. Testy wymagane 4815 OK, 2 pominięte. Osobno 11 znanych błędów KSeF. Po zalogowaniu sprawdzono kartę CAPRI, powrót i zaznaczenie 54 sztuk Arte na Puławskiej bez zapisu. |
| 09.12.2026 15:42 (CET) | HR: umowa zlecenie bez nadgodzin, etap 1 (PR #77); w tym samym obrazie Biblioteka: mieszane wypożyczenia katalogów, producenci, seryjny druk etykiet QR (8d15a98) | 62ac680b0ac61638954ed6c7f26cdab956eaccee | sha256:2d4aa5fcde632d2ea7e6dd6905e2c2da1568cedf5da332afb00b7a7ed1b93ac4 (run 48324162704) | Bez zmian, 68 migracji. Kopia /data/backups/walldecor-20261209-144154-1.db zweryfikowana przy starcie kontenera | Coolify mbik8fcmshwe23bmw0ao1qss finished, running:healthy. Health 200, /login 200, /hr/time-tracking/overtime bez sesji przekierowuje do logowania. Widoki po zalogowaniu (konto osoby na UZ bez działu Nadgodziny, raporty) NIE były sprawdzane na produkcji — tylko w testach Playwright przed scaleniem. Nie porównano config ID obrazu z `.Image` kontenera (brak dostępu do Dockera na VPS z tej sesji); potwierdzony jest digest w `WALLDECOR_APPROVED_IMAGE` i log budowania Coolify z commita 62ac680. |
| 09.12.2026 14:29 (CET) | Walidacja pól wypożyczenia | 953a214aa87df4ceaa796a6c718030dcd8955dca | sha256:aa595f7807fd8db403aba8100192dd7dfef16e4ff238a42098154bc4018f396a (run 48309883685) | Bez zmian, 68 migracji. Sprawdzona kopia /data/backups/walldecor-20261209-132856-1.db | Coolify 5gtcnlflzfic9bznomgccunv finished, running:healthy. Health 200. W formularzu Puławskiej po zalogowaniu sprawdzono komunikat przy błędnym telefonie i jego zniknięcie po poprawieniu numeru. Formularz anulowano bez zapisu. |
| 09.12.2026 13:00 (CET) | Podgląd okładek | 7ccaa29155a6543b89a8b517a3e1410039184904 | sha256:fd6dad32193a4c9148dc278b879a45469e2519c11088216b9ac4c3e0eef41abc (run 48294508720) | Bez zmian, 68 migracji. Sprawdzona kopia /data/backups/walldecor-20261209-115946-1.db | Coolify 5okfopni6eqhseayghhaxkka finished, running:healthy. Health 200. Po zalogowaniu otwarto zdjęcie Arte Alaya w Bibliotece i potwierdzono zachowanie filtra oraz powrót fokusu do miniatury. |
| 09.12.2026 08:27 (CET) | Seryjne QR przy wydaniu i zwrocie | 977a6113f114e4f7862846184394c795b6f1c8a1 | sha256:e911baffbffba4ae3abe4744c817bada01434a91b691e5d3696b8ea625c8f524 (run 48249733931) | Bez zmian, 68 migracji. Sprawdzona kopia /data/backups/walldecor-20261209-072644-1.db | Coolify pab3ivgo4cbtdczgz73ipz1f finished, running:healthy. Health 200, rejestr i Biblioteka wymagają logowania. Lokalnie sprawdzono zapis wydania, zwrot częściowy i końcowy z kaucją w mobilnym Chromium z symulowanym aparatem. Bez zmiany trybu salonów. Na produkcji nie sprawdzono sesji pracownika ani fizycznego aparatu. |
| 08.12.2026 22:40 (CET) | [Ekran klienta](EKRAN-KLIENTA.md), oba salony | 7b409ed3953f2df98e1854a73be0197d750c56b5 | sha256:a655f1821fea98eec72f6b5d9ee95ef4ffdffff59afbf56d6a3dd408d164dff1 (run 48165375131) | 66 → 68, customer_display i display_both_salons. Sprawdzona kopia /data/backups/walldecor-20261208-213958-1.db | Coolify jvcgjwsxbdtol3phu8f7uur1 finished, running:healthy. Checkout c74cdff. Panel Puławskiej i Nowy PDF po zalogowaniu, ochrona panelu, publiczny tablet i odbiór bez dostępu do plików bez sesji. Jagiellońska potwierdzona migracją. Podpis, odczyt QR i odtworzenie obu dokumentów sprawdzone lokalnie na danych testowych. Do wykonania parowanie i próba na sprzęcie salonów. Poprzedni obraz z okładkami w wierszu poniżej. |
| 08.12.2026 22:28 (CET) | Zdjęcia okładek w spisie, Bibliotece i wypożyczeniach | 372cccf1d3f7d8b4d2787aacf1f1aa8b5b696aa3 | sha256:20ab2415f7c4605372472b17742d58e470a099b78b16e109fe948b8975cbbf89 (run 48161731578, próba 2) | 65 → 66, 20261208210000_library_cover. Sprawdzona kopia /data/backups/walldecor-20261208-212817-1.db | Coolify iqgog9fgividev59003cnkuv finished, running:healthy. Checkout 7b409ed zawiera identyczny Dockerfile.coolify. Obraz pochodzi z 372cccf i nie zawiera podpisów. Po zalogowaniu sprawdzono okno aparatu i pliku, filtr brakujących zdjęć oraz rejestr. Anonimowy odczyt przekierowuje do logowania. Zapis i miniatury testowano lokalnie. Bez porównania ID kontenera. Powrót do obrazu 606b370 pozostawia tabelę zdjęć. |
| 08.12.2026 19:26 (CET) | Spis czyta karty partiami po 200. [Instrukcja](BIBLIOTEKA-SPIS.md) | 606b370d84eded22fc87de4232b3117e88bf438a | sha256:994093460f0852174928d5d2b728bdfdf00278feb8a48639bd562f524a2ac46d (run 48127268375) | Bez nowej migracji. Sprawdzona kopia /data/backups/walldecor-20261208-182603-1.db | Coolify joj1atmad2rgcgyxa8rzjtef finished, running:healthy. Po zalogowaniu Puławska pokazuje 1012 kart, wyszukiwanie i podgląd QR działają. Bez zapisu stanów i bez testu fizycznej drukarki. Oba salony sprawdzono lokalnie na 1129 kartach. Nie porównano ID kontenera. Poprzedni obraz ma błąd spisu. |
| 08.12.2026 19:10 (CET) | Inwentaryzacja i etykiety QR | 82b473bf2f6e92df0efb66ad1157a7b563d8f327 | sha256:35dbfb3ee86eb8054db9809dfe7e65908eee97098f35c33a9023e4847c48d5f4 (run 48124147460) | 64 → 65, 20261208200000_library_count. Sprawdzona kopia /data/backups/walldecor-20261208-181012-1.db | Coolify teendpbplyhfjhzeyhrzxbfr finished. Skan działał, pełny spis zgłaszał P2029. Poprawiono w 606b370. |
| 08.12.2026 18:36 (CET) | „Wynik teraz”: okresy i paski bez kwot dla nie-adminów (#75); zasady obsługi klienta i szkolenie (#71); dostęp do obu salonów, wybór kasy i filtry Biblioteki (#76) | `bc0113217ac639aec9654d4beb704e8a5f8a8630` | `sha256:7a5bd985ba0877668bbd3347c588d9e8511c5173785bccdd21287d8737edced4` (run `48113746888`) | 62 → 64: `20261208090000_knowledge_rules_training`, `20261208180000_salon_access`. Kopia `/data/backups/walldecor-20261208-173652-1.db` | Coolify `w1avg9c7ms5z6hy8b4fxxipy` finished, `running:healthy`; `/login` i `/api/health` 200, `/finance` i `/training` przekierowują na logowanie. Widoków po zalogowaniu nie sprawdzono; porównania image ID nie wykonano. Obraz do cofnięcia: `sha256:43e988272e3639c61c104b42bbf82004f019012b1c525bb4a919d79075590238` (#73) |
| 08.12.2026 16:53 (CET) | Karta HR przy zakładaniu i edycji konta (#74) | `5fd233637b4b3bb8a7e9f37bc870ac8b04007e5e` | `sha256:a9d88733084934971ac29f8d20fac20dffc515c1161dabd46b05c5fa010df123` (run `48096288755`) | Bez migracji HR. Kopia `/data/backups/walldecor-20261208-155255-1.db` | Coolify `ix1vdlp8swlzqerzzlc0avp8` healthy. Poprzedni obraz odczyta zapisane karty, ale nie utworzy ich w ustawieniach konta. |
| 08.12.2026 16:14 (CET) | Przypisanie kont do HR i kasa kierownika (#72) | `4d855e3980445e79e6f069084e38e5524ef3d2e1` | `sha256:bdd9ac96fe15054f14b65307fbb82216a67478fa8fc6d106072cc2a1479c6d29` (run `48086776449`, próba 2) | Bez migracji. Kopia `/data/backups/walldecor-20261208-151412-1.db` | Coolify `kogintbrrb7k7gmgcunfaina` healthy. Sprawdzono okno przypisania. Powrót do obrazu #70 zachowuje powiązania i wyłącza dostęp kierowników do kasy. |
| 08.12.2026 15:16 (CET) | Kontakty biur i dodawanie wzorników przez pracowników (#69, #70) | `fe50cb10b2bf0108780635b14df148d660b25a89` | `sha256:b07afa61a7e479765e16b803f010e50925245802cbe3a8ae092d239fd1e7d2dd` (run `48076622290`) | Kopia `/data/backups/walldecor-20261208-141556-1.db`. Zastosowano `20261208000100_loan_office`. | Coolify `xc4i7vkcedpvh2ghdhzkjcab` healthy. Sprawdzono oba formularze jako administrator. Przy powrocie do #68 zachować kolumnę office z domyślną pustą wartością. |
| 05.12.2026 13:52 (CET) | Wypożyczenia bez kaucji dla biur archi (#68) | `50c5656e60d0f480e53524be313ac6bb5e47ce48` | `sha256:177bc47a0fa88efc601fde20e309b73f739810e6ad1dcbb2c2291c61f97b0b56` (run `47520796903`) | Bez migracji. Kopia `/data/backups/walldecor-20261205-125158-1.db` | Coolify `qcjpmm2qexuto7sluoxcb7j6` healthy, /api/health 200, /wyp 307 do logowania. Powrót do obrazu #67 zachowuje wpisy z zerową kaucją, ale przywraca poprzedni wydruk. |
| 04.12.2026 16:40 (CET) | Biblioteka, zbiorcze powiązania (#67) | `44b5139d457d4e88538552bf4357a61ff720e153` | `sha256:5487f8602fcf212c58823bce0558d892baf0ae942215abb99f0205380c1f22de` (run `47365194372`) | Bez zmian schematu. Kopia `/data/backups/walldecor-20261204-153949-1.db` | Coolify `a5a1k4kz56uy5fyhwx5vlzud` healthy. Log i panel potwierdzają 317 nowych powiązań. Powrót do obrazu #66 zachowuje dane. Powiązania można odpiąć z kart według historii shop.match. |
| 04.12.2026 15:52 (CET) | Biblioteka, odstępy i ponowienia po HTTP 429 (#66) | `928351a4b76021bb5785e8f627adeafbfbfa0393` | `sha256:045511a0d04b37cb12a9fb40e040e566c025efa5d5529b86cd1efc88bfa25f66` (run `47356042516`) | Bez zmian schematu. Kopia `/data/backups/walldecor-20261204-145233-1.db` | Coolify `kqqiqcnh4y5nvxblawjsflnk` healthy. Wynik próby Lanai w project_status.md. Powrót przez obraz #65 z poprzedniego wiersza. |
| 04.12.2026 15:35 (CET) | Biblioteka przez Studio, producent i sortowanie (#65) | `cb1829a2b25365d5ca3929b525dcc13764c12f60` | `sha256:04cfe47e3ca1b81223aa60ee7993e125ba6ff0cf8f381fdc282643d1cbdb9bc3` (run `47353521632`) | Bez zmian schematu. Kopia `/data/backups/walldecor-20261204-143530-1.db` | Coolify `huildyuh9i2sejkmxdgn7jex` healthy. Menu zapisane, 1024 węzły. Pierwsza próba sprawdzenia kart Lanai trafiła na HTTP 429. Studio #101, commit `4061673ecc69ed8ec07d85c8cfc59196bfb281df`, wdrożenie `qawvga5wsufbsz9mxenj3dza`. |
| 04.12.2026 15:16 (CET) | Finanse: przychody z Subiekta automatycznie o 9:00 i 20:00, z zapisem obu salonów (#64); przy wdrożeniu w Coolify `SUBIEKT_BRIDGE_AUTO_SYNC` zmienione z `off` na `on` (tylko produkcja) | `e4e542a` | `sha256:3fe03b69fb373c2e314640372cd044958bcf5005323eb8e467f7f8f5088bb5b0` (run `47350136301`) | brak (60, bez oczekujących) | `running:healthy`; deployment `tgztnpjrqtvgihkqipobst4a` (rolling update); w logu startu kopia `/data/backups/walldecor-20261204-141558-1.db` i „No pending migrations to apply”. Pierwszy przebieg (nadrobiony slot 04.12 9:00) ok. minuty po starcie: `SUBIEKT_AUTO_SYNC` status OK, 73 wiersze. Porównanie wszystkich 61 zapisanych przychodów 2025–2026 przed i po: zmieniły się tylko cztery kwoty grudnia 2026 (razem 51 543,99 → 69 711,69 zł), ręczny rok 2025 bez zmian; na `/finance/revenue` wszystkie miesiące 2026 „zgodne”, przycisk „Odczytaj teraz” widoczny (nie klikany). Porównania image ID z `.Image` kontenera nie wykonano. Wdrożenie na polecenie właściciela z 04.12. Wyłączenie automatu: `SUBIEKT_BRIDGE_AUTO_SYNC=off` i ponowne wdrożenie. Obraz do cofnięcia: `sha256:54823ac51fc80f5611d8b21971837d37e24ab0c21173f3c67da83f796b6525d9` |
| 04.12.2026 12:43 (CET) | Biblioteka (#63) | `31f3912baf38b8bff90da1c6a8f9789b7b403bb3` | `sha256:54823ac51fc80f5611d8b21971837d37e24ab0c21173f3c67da83f796b6525d9` (run `47325380838`) | 59 → 60, `20261204000100_library`. Sprawdzona kopia `/data/backups/walldecor-before-library-20261204-113700.db`. Próba zachowała historię wypożyczeń. | Coolify `gljwc93qjde45gugel5pm0qx` healthy, zgodne warstwy amd64, SQLite OK, brak błędów FK. Import potwierdzony w bazie, oba moduły wymagają logowania. |
| 03.12.2026 19:22 (CET) | Wypożyczenia wzorników pod `/wyp` (#62) | `8992e94a75baf14d8b72b9382a54e4cd5b7a10dc` | `sha256:cf0370384fbba3ff7acac5b90032dc7441bd66a58ec47d2356dd6ba8f6470cf7` (run `47170381561`) | 58 → 59, `20261203000100_sample_loans`. Próba na kopii OK. Kopie w `/data/backups/` — `walldecor-before-loans-20261203-1848.db` i `walldecor-20261203-182222-1.db` | Coolify `swbtsgbhghqilzjhaneagfbd` zakończone, kontener healthy, zgodne warstwy obrazu. SQLite integrity OK, zero błędów FK i migracji. Bez sesji przekierowanie do logowania z powrotem do /wyp. Po zalogowaniu sprawdzono rejestr i formularz z terminem +3 dni, bez zapisu danych testowych. Poprzedni obraz `sha256:d0686f1fecac5636e02b0db0764bd4658d4bb9febe4799383fe9e90d82a61d35` (commit `1f6348c`). |
| 30.11.2026 22:30 (CET) | Finanse: zobowiązania na dashboardzie z niezapłaconych faktur skrzynki KSeF zamiast ręcznego wpisu, filtr skrzynki `OUTSTANDING` z adresu (#60) | `1f6348c` | `sha256:d0686f1fecac5636e02b0db0764bd4658d4bb9febe4799383fe9e90d82a61d35` (run `46515033952`) | brak (58, bez oczekujących) | `running:healthy`; deployment `lb98docksk4v5xglfnmglg6g` (ok. 1 min, rolling update); w logu startu kopia `/data/backups/walldecor-20261130-212958-1.db` i „No pending migrations to apply”. W zalogowanym widoku (tylko odczyt): brak przycisku „Aktualizuj zobowiązania”; „Netto: 265 767,51 PLN”, „Faktury do zapłaty: 146 · 240 029,88 PLN”, „Środki po zobowiązaniach” = Dobry, 76% progu „Bardzo dobry”, po terminie 22 dokumenty / 25 451,31 PLN, 133 częściowo zapłacone lub nieustalone odjęte pełnymi kwotami; link otwiera `/finance/ksef` z filtrem „Wszystkie niezapłacone” — 146 dokumentów, suma wyników 240 029,88 PLN (zgodna z dashboardem). Tabela `CashLiabilitySnapshot` i jej dane bez zmian. Wdrożenie na polecenie właściciela z 30.11 („scal oraz wdróż #60”). Obraz do cofnięcia: `sha256:df7ac2a7252e32b69852937c1ca59dec09efdda51e15ac2490285fdd256ae9b4` |
| 30.11.2026 22:09 (CET) | Finanse: „Uzupełnij netto” dla dokumentu PLN bez netto (#59) | `9677241` | `sha256:df7ac2a7252e32b69852937c1ca59dec09efdda51e15ac2490285fdd256ae9b4` (run `46511268905`) | brak (58, bez oczekujących) | `running:healthy`; deployment `fuspzlbmzyxg6xpzwrvx9evd` (ok. 1 min, rolling update); w logu startu kopia `/data/backups/walldecor-20261130-210853-1.db` i „No pending migrations to apply”. Nowy endpoint `PATCH /api/finance/ksef/invoices/[id]/net` odpowiada (dla PL/3/10/2026 zwrócił 409 z blokady importu — faktura ma szkic importu, więc zgodnie z regułą zmiana idzie przez szkic). Netto PL/3/10/2026 uzupełnione ścieżką szkicu importu: cofnięcie zatwierdzenia → netto 700 / VAT 0 → ponowne zatwierdzenie (wersje szkicu 8 → 11, płatność PAID 09.10 i klasyfikacja PUL bez zmian); październik: koszty netto 313 524,00 zł, różnica netto 86 290,17 zł. Wdrożenie na polecenie właściciela z 30.11 (wybór „Funkcja w aplikacji”). Obraz do cofnięcia: `sha256:bf8b57fbc1d26ec880499dd2c22684b61215685100699529b0c16ea76b57484b` |
| 30.11.2026 21:24 (CET) | Finanse: sprzedaż netto z Subiekta GT, wygaszony kanał Ecommerce, zamykanie okresu z dashboardu (#57); przed wdrożeniem zmieniona w Coolify `SUBIEKT_BRIDGE_WAREHOUSE_MAP` na `PUŁ:PUL,MAG:JAG,INT:PUL` (produkcja i preview) | `9881204` | `sha256:bf8b57fbc1d26ec880499dd2c22684b61215685100699529b0c16ea76b57484b` (run `46503321489`) | brak (58, bez oczekujących) | `running:healthy`; deployment `ou08ejjyr0s8tcfww6lvliwj` (ok. 1 min, rolling update); w logu startu kopia `/data/backups/walldecor-20261130-202426-1.db` i „No pending migrations to apply”; z zewnątrz `/login` → 200. Nowy kod potwierdzony w zalogowanym widoku dashboardu (tylko odczyt, przeglądarka właściciela): przychody netto z Subiekta w sty–lis, wynik netto kwi–wrz i lis (sierpień 24 415,95 zł), październik bez kosztów netto przez fakturę PL/3/10/2026 bez netto, sty–mar koszty z arkusza, brak kanału Ecommerce, przycisk „Zamknij okres” w zakończonych miesiącach. Porównania image ID z `.Image` kontenera nie wykonano (brak dostępu do terminala z API). Wdrożenie na polecenie właściciela z 30.11 („scal PR i wdróż na produkcję”). Obraz do cofnięcia: `sha256:e939a25e414e688f1ca8821db8d70239700297b3fcb3c1f46f7b34f4579043c4` |
| 27.11.2026 15:45 (CET) | Wynagrodzenia, etapy 2–5 planu: automat 1. dnia miesiąca (#49, z #43), stawka godzinowa i przypomnienie przed wypłatą (#50, z #44), wykonawcy poza HR (#53, z #45), strona szczegółów rozliczenia i scenariusz „miesiąc właściciela” (#54, z #46); naprawa dwóch niestabilnych testów (#51) | `36263d6` | `sha256:e939a25e414e688f1ca8821db8d70239700297b3fcb3c1f46f7b34f4579043c4` (run `46016756972`) | 57 → 58 (`20261124180000_payroll_auto_carryover`) | `running:healthy`; deployment `wymhpdnwkonbr8akjzhex7ka` (ok. 1 min); w logu startu kopia `/data/backups/walldecor-20261127-144514-1.db`, zastosowana migracja `20261124180000_payroll_auto_carryover` i pierwszy wpis harmonogramu `PAYROLL_PAY_REMINDER` (kod etapu 3; za listopad nikt nie czekał, powiadomienia nie wysłano); automat przenoszenia wyłączony do włączenia przez właściciela w „Ustawieniach płac”; z zewnątrz `/login` → 200, `/hr/payroll` bez sesji → logowanie; widoku po zalogowaniu nie sprawdzano z zewnątrz (potwierdza właściciel). Wdrożenie na polecenie właściciela z 27.11 („po dokończeniu zrób wdrożenie”). Obraz do cofnięcia: `sha256:bead23e624f3e34f7d46fa66fb385613daf4e4cc7e8646bf70ac909d67d1da1f` |
| 25.11.2026 11:08 (CET) | Wynagrodzenia: arkusz miesiąca (#48, etap 1 z #42); plan (#47) | `4a65119` | `sha256:bead23e624f3e34f7d46fa66fb385613daf4e4cc7e8646bf70ac909d67d1da1f` (run `45456943327`) | 56 → 57 (`20261124120000_payroll_month`) | `running:healthy`; w logu startu kopia `/data/backups/walldecor-20261125-100843-1.db` i zastosowana migracja `20261124120000_payroll_month`, która istnieje tylko w tym obrazie; widoku po zalogowaniu nie sprawdzano z zewnątrz (potwierdza właściciel) |
| 20–24.11.2026 (data wdrożenia nieodnotowana; obraz zbudowany 20.11) | wpis odtworzony 25.11 ze stanu Coolify — wdrożenia nie odnotowano w rejestrze; zakres: wszystko z `main` do PR #40 | `bd3bf6f` | `sha256:2771b6601b3757465d860b8d083a3c2874ad67d77c34fd217bd8766cd215051f` (run `44761302672`) | do 56 | stan odczytany 24.11: `running:healthy`, `WALLDECOR_APPROVED_IMAGE` wskazywał ten digest |
| 27.10.2026 11:28 | KSeF: podświetlanie terminów płatności (#34, #35) | `59a1b60` | `sha256:2219392aff08ce15f98bc3d0b5fc9ca4bbef06c313b140bf0aca675da2cfc548` (run `40486237652`) | brak | `running:healthy`; nowy kod w `page-ea7eaf53…js`, 8 wierszy z kolorem na żywej liście |
| 26.10.2026 18:17 | Montaże: poprawki UX, e-maile alertów (#32) | `40637b6` | `sha256:e9f58f95…52fd9e` (run `40375069002`) | brak | `running:healthy` |
| 26.10.2026 16:02 | Montaże: cyfrowy protokół odbioru (#31) | `64ab504` | `sha256:672f6efb8d66754c86ad86b53f15599ca42e90f12b8378083618a41e8b77ec31` (run `40350166671`) | 49 → 55 | `running:healthy` |

Uwaga: PR-y #29 (KSeF: kopiowanie sumy, tytuł przelewu), #34 i #35 weszły do `main`
przed wdrożeniem 27.10 11:28. Dwa „deploye" tego dnia (09:36 i 10:09) tylko ponownie
uruchomiły obraz z 26.10 18:17, bo nie ustawiono nowego `WALLDECOR_APPROVED_IMAGE`.
Status `finished` w Coolify nie dowodzi, że działa nowy kod — po wdrożeniu sprawdzamy
obecność zmiany w plikach JS na produkcji (lub w działającym widoku).

## Procedura wdrożenia — po zgodzie

1. Potwierdzić zielony run GitHub Actions i jego dokładny digest.
2. Potwierdzić, że VPS potrafi pobrać ten obraz, bez uruchamiania go na produkcji.
3. Sprawdzić trwałe wolumeny i aktualny stan migracji SQLite; wykonać i zweryfikować
   backup przed zmianą uruchomionej wersji.
4. Uzyskać zgodę użytkownika na konkretny digest.
5. Ustawić `WALLDECOR_APPROVED_IMAGE` na ten digest i w istniejącym zasobie Coolify
   uruchomić wyłącznie zatwierdzony obraz przez `/Dockerfile.coolify`.
6. Powiązać zatwierdzony digest GHCR z wariantem `linux/amd64` i porównać jego
   image/config ID z `.Image` uruchomionego kontenera; lokalny tag Coolify nie
   potwierdza tożsamości obrazu. Sprawdzić health i rzeczywisty przepływ logowania
   pod `https://app.walldecor.pl`.
7. Dopisać wiersz do rejestru wdrożeń powyżej (commit, pełny digest, migracje, weryfikacja).

## Cofnięcie zmiany

Zachować poprzedni obraz i zatwierdzony digest. Rollback aplikacji nie cofa
migracji bazy, dlatego zgodność schematu trzeba sprawdzić przed rollbackiem.
Nie usuwać wolumenów ani uruchamiać `db push --accept-data-loss`.

Konfigurację źródła można przywrócić do Dockerfile z repozytorium
`peterlesniewski-lang/walldecor-app`, gałęzi `main`, pliku `/Dockerfile`.
Pozostawić Auto Deploy wyłączony; taki rollback konfiguracji ponownie wymaga
budowania na VPS i nie jest docelową ścieżką wdrożeń.
