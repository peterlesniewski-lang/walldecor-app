# Ekran klienta

Puławska i Jagiellońska startują razem. Każdy salon ma własne stanowiska i oddzielny przełącznik w ustawieniach administratora. Dotychczasowy wydruk działa również bez tabletu.

## Pierwsze połączenie

1. Na tablecie otwórz [ekran](https://app.walldecor.pl/ekran) w osobnym profilu bez konta pracownika. Użyj zwykłej karty, wyłącz zapamiętywanie formularzy, przypnij przeglądarkę w trybie kiosku. Wybierz **Wygeneruj kod parowania**.
2. Na komputerze jako administrator lub kierownik swojego salonu otwórz [Ekran klienta](https://app.walldecor.pl/ekran-klienta). Sprawdź salon. W zakładce **Stanowiska** dodaj ladę, wybierz ją i rozwiń **Połącz tablet**. Wpisz kod w ciągu 5 minut. Paruj przy urządzeniu.
3. Sprawdź nazwę salonu na ekranie powitalnym i połączenie przy ladzie. Na każdym rzeczywistym modelu tabletu i telefonu sprawdź przewijanie, podpis palcem, skan, zapis i powrót do powitania na neutralnym dokumencie testowym. Po utracie urządzenia odłącz je z panelu. Nowe parowanie zastępuje poprzednie.

## Obsługa klienta

- W **Wypożyczeniach** zapisz operację i wybierz **Do podpisu** lub **Pokaż na tablecie** przy potwierdzeniu. Podpis dotyczy konkretnej wersji. Odmowa i poprawka nie cofają wydania ani kaucji. W razie zmiany zapisz poprawną operację i pokaż aktualną wersję.
- W **Nowy PDF** przeciągnij eksport, sprawdź nazwę, cel, treść oświadczenia i wszystkie strony. Limit wynosi 20 MB i 50 stron. Przy odrzuceniu pliku chronionego, interaktywnego lub zbyt złożonego wyeksportuj prostą kopię PDF. Klient widzi statyczne strony. Sprawdź szczególnie drobny druk i wypełnione pola.
- Sprawdź odbiorcę, salon i ladę przed wysłaniem. Wybierz **Pokaż klientowi** albo **Poproś o podpis**. Klient może powiększyć dokument, poprosić o poprawkę lub odmówić. Prezentacja trwa 3 minuty z możliwością przedłużenia. Przy błędzie zapisu sprawdź stan i ponów zapis tego samego potwierdzenia.
- Po podpisie klient skanuje QR i naciska **Pobierz dokument**. Kod jest ważny do 90 sekund i działa na jednym telefonie. Telefon może ponawiać pobranie przez 10 minut. Dla samego podglądu udostępnij oznaczoną kopię ręcznie. Chroń QR przed osobami postronnymi.
- Przed następnym klientem wybierz **Wyczyść ekran** i sprawdź powitanie. Zamknięcie unieważnia niewykorzystany kod. Osobno można odwołać dostęp do pobierania. Zapisane na telefonie kopie pozostają u klienta.
- W **Historii** można pobrać i wydrukować podpisany dokument oraz ponownie wystawić QR po sprawdzeniu odbiorcy. Podpisane potwierdzenia wypożyczeń są dostępne też przy operacji. Wgrane PDF widzi autor oraz osoby zarządzające w zakresie salonu.

Podpis jest graficznym potwierdzeniem z treścią oświadczenia, czasem i powiązaniem z wersją dokumentu. Aplikacja nie weryfikuje tożsamości podpisującego i nie składa podpisu kwalifikowanego. Przed stosowaniem ustalcie zasady weryfikacji osoby, treść oświadczeń i okres przechowywania.

## Utrzymanie i odzyskiwanie

- Produkcja korzysta z jednego trwałego wolumenu. SQLite zawiera powiązania, zdarzenia i skróty. Prywatne pliki są w /data/customer-display. Obraz podpisu oczekujący na złożenie PDF jest usuwany z bazy po sfinalizowaniu. Podpisane dokumenty pozostają w archiwum. Co godzinę aplikacja ponawia niedokończone zapisy i sprząta nieużywane szkice starsze niż doba. Usuwanie plików może nastąpić później. Kopie zapasowe mają osobną retencję.
- Przy starcie przed migracją powstaje kopia SQLite. Po pojawieniu się dokumentów działa również kopia dzienna. Obok bazy w backups zachowaj razem migawkę, odpowiadający plik .display.sha256 i katalog display-files. Kontroluj logi Ekranu klienta i miejsce. Pliki kopii są współdzielone według skrótu i nie są automatycznie usuwane. Ustal rotację i zaszyfrowaną kopię poza serwerem. Sam wolumen nie chroni przed utratą serwera.
- Odtwarzaj najpierw w izolacji. Sprawdź SQLite przez PRAGMA quick_check i manifest przez sha256sum -c z katalogu display-files. Odtwórz wskazane pdf i pages z zachowaniem ścieżek, właściciela aplikacji oraz prywatnych praw dostępu. Porównaj SHA-256 pobranego podpisanego dokumentu z DocumentConfirmation.signedHash. Przed przywróceniem ruchu odłącz stare urządzenia i unieważnij dostępy. Przywracanie całej bazy cofa też zmiany innych modułów.
- W razie incydentu wyłącz moduł w ustawieniach odpowiedniego salonu i wróć do papieru. Zachowaj pliki i tabele. Obie migracje są addytywne. Przy wycofaniu obrazu zachowaj kopię danych i sprawdź zgodność wersji. Ponowne uruchomienie aplikacji respektuje ustawienia salonów.
- Test lokalny wymaga SQLite, qpdf, Popplera, czcionek i Chromium Playwright. Uruchom npm test -- display oraz npx playwright test e2e/customer-display.spec.ts. Test przeglądarkowy korzysta z odrębnej bazy i syntetycznych dokumentów.
