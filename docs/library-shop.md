# Biblioteka i odczyt IdoSell

## Konfiguracja serwera

Na produkcji ustaw w obu aplikacjach tę samą losową wartość `LIBRARY_STUDIO_TOKEN` (32 bajty w zapisie hex, tylko runtime). Po restarcie Biblioteka czyta menu i produkty przez HTTPS z `pro.walldecor.pl/api/library/read`. Klucz sklepu pozostaje w Studio. Token ma pierwszeństwo, a błąd Studio zatrzymuje odczyt. Pierwszy przebieg pobiera menu. Produkty i tagi dotyczą wyłącznie potwierdzonych powiązań. Aby zatrzymać harmonogram, ustaw `LIBRARY_SHOP_SYNC=off` i uruchom aplikację ponownie.

Wariant bezpośredni jest dostępny po usunięciu tokenu Studio. Po migracji bazy ustaw `LIBRARY_IDOSELL_DOMAIN` na samą domenę panelu oraz `LIBRARY_IDOSELL_KEY` na dedykowany klucz z prawem odczytu menu i wyszukiwania produktów. Nie używaj prefiksu `NEXT_PUBLIC_`. W produkcji skonfigurowany odczyt działa domyślnie co tydzień. Na czas pierwszej próby ustaw `LIBRARY_SHOP_SYNC=off`, aby pozostawić wyłącznie przycisk administratora. Poza produkcją harmonogram wymaga `LIBRARY_SHOP_SYNC=on`. Po zmianach uruchom ponownie proces Next.js. Usunięcie klucza i restart zatrzymują oba tryby. `LIBRARY_SHOP_TAGS=off` wstrzymuje ocenę nowych sugestii i zachowuje wcześniejsze decyzje.

Zakres to sklep 1, menu 1, język polski i domena publiczna walldecor.pl. Klient Admin API v8 korzysta z GET menu/menu oraz odczytowego POST products/products/search. Kontrakt sprawdzono w kopii specyfikacji IdoSell Admin v8.1. Żadne zmiany Biblioteki nie trafiają do IdoSell.

## Pierwsze użycie

1. Na liście Biblioteki rozwiń IdoSell i wybierz „Odśwież teraz”. Pierwszy przebieg pobiera indeks menu. Produkty pobiera tylko dla już przypiętych kolekcji.
2. Otwórz kartę katalogu. Sprawdź ścieżkę, markę i wydanie przed przypięciem jednego lub kilku węzłów. Trop z arkusza jest sugestią. Zapisz powiązania i odśwież kolekcję. Sprawdź produkty, wyklucz obce pozycje i ponów zapis. Próbki rozpoznawane po nazwie mogą wymagać ręcznej korekty zakresu.
3. Opcjonalnie wprowadź pełną listę oczekiwanych kodów wyświetlanych przez sklep, po jednym na wiersz. Wynik dotyczy kodów. Bez spisu kompletność pozostaje nieznana. Brak potwierdzonej karty może oznaczać inny adres kanoniczny lub brak danych. Status ABSENT wymaga dopasowania każdego oczekiwanego kodu do ukrytych produktów. Sam pusty węzeł daje REVIEW. VISIBLE wymaga publicznej karty z końcowym polskim adresem i zgodnym adresem kanonicznym. PARTIAL oznacza co najmniej jedną kartę publiczną i oczekiwane kody bez potwierdzenia.
4. Przejrzyj tagi dla produktów. Reguła 1 rozpoznaje polskie nazwy parametrów stylu, motywu i efektu lub faktury. Klucz decyzji obejmuje produkt, identyfikatory parametru i wartości oraz znormalizowane etykiety. Zatwierdzenie, korekta i odrzucenie są trwałe. Cofnięcie jest dostępne przy pojedynczej decyzji. Zniknięcie zaakceptowanego dowodu usuwa tag z indeksu tego produktu i kieruje go do przeglądu. Ręczne tagi kolekcji pozostają niezależne.
5. Porównanie salonów używa obecności sprawnego egzemplarza lub egzemplarza w naprawie, także podczas wypożyczenia. Brak wymaga potwierdzonego spisu bez aktywnych i oczekujących sztuk. Rozbieżność oznacza inne oznaczenie w parametrze sklepu, w tym brak oznaczenia przy potwierdzonej obecności.

## Automatyczna akceptacja po pilotażu

Domyślnie każda sugestia czeka na decyzję. Po niezależnej walidacji redaktor może wskazać na serwerze konkretne pary w `LIBRARY_SHOP_AUTO_RULES`, w formacie `IDparametru=IDwartości` oddzielonym przecinkami. Przy rozpoczęciu odczytu aplikacja sprawdza każdą taką regułę i obie znormalizowane etykiety. W aktywnych kolekcjach potrzeba minimum 100 różnych produktów z aktualnym dowodem i ręczną decyzją, w tym co najmniej 95% akceptacji bez zmiany znaczenia etykiety. Sprzeczne oceny produktu liczą się jako błąd. Decyzje automatu nie wchodzą do próby. Dobór niezależnej próby i okresową kontrolę prowadzi redaktor.

Automat dotyczy tylko nowych lub nierozstrzygniętych dowodów. Pomija ręczne decyzje i cofnięcia. Zapisuje wersję reguły, wynik próby, czas i źródło. Usunięcie pary z konfiguracji zatrzymuje nowe automatyczne decyzje. Wcześniejsze można cofnąć na karcie. Zmiana dowodu wymaga ponownej oceny.

## Harmonogram i awarie

Proces Node sprawdza termin przy starcie i co 15 minut. Pełny odczyt przypada siedem dni od rozpoczęcia ostatniego pełnego przebiegu, także ręcznego lub nieudanego. Odświeżenie jednej karty nie przesuwa terminu. Ręczne uruchomienie używa Next.js after i wymaga stale działającego serwera. Stan, blokada i ostatni sukces są w LibrarySync. Po przerwaniu procesu blokada wygasa po 10 minutach bez sygnału. Po błędzie można od razu ponowić odczyt ręcznie. Następny przebieg czyta od pierwszej strony. Po przerwaniu ręcznego zapisu pojedynczego powiązania sprawdź wynik i ponów zapis.

Granica zapisu to jedna kolekcja. Odczyt sprawdza numer strony, stałą liczbę wyników, powtórzenia ID i kompletność stron. Błąd pozostawia poprzedni indeks kolekcji. HTTP 429 i błędy serwera mają ograniczone ponowienia. Odczyt publiczny ignoruje przekierowania poza domenę sklepu i kategorie zbiorcze. Przy przestojach sprawdź datę ostatniego sukcesu i komunikat na karcie.

## Dowód i otwarte sprawdzenia

Test `npm test -- __tests__/integration/library/shop.test.ts` korzysta z osobnej SQLite, rzeczywistych migracji i syntetycznych odpowiedzi HTTP. Sprawdza m.in. przerwany odczyt, zachowanie decyzji, blokadę, termin, pusty węzeł i błędne przekierowanie. Przykładowa odpowiedź kontraktowa w teście jest syntetyczna.

Publiczny odczyt 4 grudnia 2026 potwierdził przekierowanie produktu 46191 do polskiej karty Kailua i jej canonical. Na karcie 46199 występują „Styl wnętrza” z japandi, „Efekty specjalne” z imitacją plecionki i oba salony. Przed uruchomieniem harmonogramu wykonaj próbę z serwera aplikacji dedykowanym kluczem. Potwierdź menu 1146, stronicowanie, identyfikatory parametrów, warianty, widoczność i zgodność kodów z wydaniem. Takiej próby Admin API jeszcze nie wykonano.

Wersja pilotażowa wymaga ręcznego przypięcia i oceny tagów. Nie agreguje wariantów w dominujący styl kolekcji, nie prowadzi globalnego słownika synonimów i nie wysyła materiałów do AI. Cofnięcie całej partii jednym przyciskiem pozostaje poza tym zakresem. Adresy niestandardowe i wspólny canonical wariantów wymagają ręcznego sprawdzenia. Brak indeksu całego asortymentu poza przypiętymi węzłami ogranicza wnioski o pełności oferty.

### Limity sklepu

Publiczne karty i przekierowania są sprawdzane pojedynczo, co najmniej dwie sekundy od rozpoczęcia poprzedniego żądania. Po HTTP 429 odczyt respektuje Retry-After i wydłuża przerwę. Przy trwałym limicie poprzedni odczyt pozostaje bez zmian. Przy pierwszym przypięciu można już ocenić pobrane produkty i tagi, a widoczność trafia do ponownej kontroli z ostrzeżeniem. Ponów odczyt po ustąpieniu limitu.

### Zbiorcze powiązania

Administrator uruchamia „Powiąż jednoznaczne kolekcje” w zakładce IdoSell. Partia pobiera bieżące menu. Wymaga jednej zgodnej pary producent i pełna nazwa wydania w polskim menu tapet, zgodnego numeru z arkusza, jeśli podano, oraz zgodnej marki wszystkich znalezionych produktów. Konflikty, wcześniejsze odpięcia, puste węzły i błędy trafiają do widoku [IdoSell · do powiązania](/biblioteka?links=review). Powód pochodzi z ostatniej partii. Ręczne przypięcie usuwa kartę z tego widoku.

Partia zapisuje produkty i sugestie tagów bez potwierdzania widoczności na stronie. Widoczność sprawdza odświeżenie karty lub pełny odczyt zgodnie z dotychczasowym harmonogramem. Dotychczasowe powiązania pozostają bez zmian. Każde nowe powiązanie ma wpis shop.match w historii i można je odpiąć w karcie. Ponowienie po przerwaniu pomija już zapisane karty.
