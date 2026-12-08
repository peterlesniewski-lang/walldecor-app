// Question bank imported once (stan na 08.12.2026).
//
// Every question points at a rule ('r:<rule key>') or at a step of a case-type procedure
// ('p:<case no>:<step no>'). At import:
// - numeric questions whose answer is computed from the rule's value are active at once,
// - every other question waits on the "do sprawdzenia" list until a person approves it.
//
// In choice questions the correct answers are listed first; the quiz shuffles the options.
import type { TopicKey } from '@/lib/knowledge/topics'

export interface SeedQuestion {
  key: string
  topic: TopicKey
  link: string
  kind: 'choice' | 'multi' | 'numeric'
  scenario: boolean
  prompt: string
  options: string[]
  correctCount: number
  answerExpr?: string
  answerUnit?: string
  tolerance?: number
  explanation?: string
}

type Extra = { scenario?: boolean; explanation?: string; tolerance?: number }

/** Single choice: the first option is the correct one. */
const c = (key: string, topic: TopicKey, link: string, prompt: string, options: string[], extra: Extra = {}): SeedQuestion => ({
  key, topic, link, kind: 'choice', scenario: extra.scenario ?? false, prompt, options, correctCount: 1, explanation: extra.explanation,
})

/** Scenario (single choice). */
const s = (key: string, topic: TopicKey, link: string, prompt: string, options: string[], extra: Extra = {}) =>
  c(key, topic, link, prompt, options, { ...extra, scenario: true })

/** Multiple choice: `correct` options first, then the wrong ones. */
const m = (key: string, topic: TopicKey, link: string, prompt: string, correct: string[], wrong: string[], extra: Extra = {}): SeedQuestion => ({
  key, topic, link, kind: 'multi', scenario: extra.scenario ?? false, prompt, options: [...correct, ...wrong], correctCount: correct.length, explanation: extra.explanation,
})

/** Numeric: `expr` may use `value` / `valueTo` of the linked rule. */
const n = (key: string, topic: TopicKey, rule: string, prompt: string, expr: string, unit: string, extra: Extra = {}): SeedQuestion => ({
  key, topic, link: `r:${rule}`, kind: 'numeric', scenario: extra.scenario ?? false, prompt, options: [], correctCount: 0, answerExpr: expr, answerUnit: unit, tolerance: extra.tolerance ?? 0, explanation: extra.explanation,
})

export const SEED_QUESTIONS: SeedQuestion[] = [
  // ─── Q1. Sztukateria ───────────────────────────────────────────────────────
  c('szt-01', 'sztukateria', 'r:szt-materialy', 'Który materiał polecisz do listwy przysufitowej w łazience?', ['poliuretan', 'gips', 'polistyren EPS', 'drewno surowe']),
  c('szt-02', 'sztukateria', 'r:szt-skala-gzymsu', 'Klient ma mieszkanie w bloku z sufitem 2,5 m. Jaką listwę przysufitową polecisz?', ['węższy profil, proporcjonalny do wysokości', 'masywny gzyms o dużej wysokości', 'każdy, bez różnicy', 'tylko rozetę']),
  m('szt-03', 'sztukateria', 'r:szt-akcesoria', 'Co zawsze dodajesz do zamówienia sztukaterii?', ['klej montażowy', 'klej do łączeń lub akryl'], ['klej do tapet', 'lakier do podłóg']),
  s('szt-04', 'sztukateria', 'r:szt-materialy', 'Klient chce listwę na zaokrągloną ścianę. Co doradzisz?', ['listwę elastyczną (flex)', 'listwę gipsową', 'listwę z polistyrenu docinaną co 5 cm', 'odradzisz sztukaterię']),
  c('szt-05', 'sztukateria', 'r:szt-materialy', 'Kiedy uzasadniona jest sztukateria gipsowa?', ['w kamienicy przy renowacji, gdy liczy się autentyczny wygląd', 'w łazience', 'gdy klient chce montować sam i szybko', 'przy najniższym budżecie']),
  n('szt-06', 'sztukateria', 'szt-zapas', 'Klient potrzebuje 32 m bieżących listwy. Ile metrów zamawiasz razem z zapasem?', '32 * (1 + value / 100)', 'm', { tolerance: 0.05 }),
  n('szt-07', 'sztukateria', 'szt-zapas', 'Obwód pokoju to 18 m. Ile metrów gzymsu liczysz z zapasem?', '18 * (1 + value / 100)', 'm', { tolerance: 0.05 }),
  n('szt-08', 'sztukateria', 'szt-zapas', 'Jaki zapas (w procentach) doliczasz przy sztukaterii?', 'value', '%'),
  c('szt-09', 'sztukateria', 'r:szt-skala-gzymsu', 'Salon w kamienicy ma 3,4 m wysokości. Jaki gzyms przysufitowy proponujesz?', ['15 cm i więcej', '5–8 cm', '8–12 cm', 'wysokość sufitu nie ma znaczenia']),
  c('szt-10', 'sztukateria', 'r:szt-skala-gzymsu', 'Sufit ma 2,9 m. Jaka wysokość gzymsu będzie proporcjonalna?', ['12–15 cm', '3–5 cm', '20 cm i więcej', '5–8 cm']),
  c('szt-11', 'sztukateria', 'r:szt-materialy', 'Listwa przypodłogowa w korytarzu będzie narażona na uderzenia. Który materiał wybierzesz?', ['duropolimer lub inny materiał twardy', 'polistyren', 'gips', 'listwę elastyczną']),
  c('szt-12', 'sztukateria', 'r:szt-materialy', 'Gdzie nie polecisz polistyrenu?', ['tam, gdzie listwa będzie narażona na uderzenia', 'na suficie', 'w budżetowym projekcie', 'w miejscu bez kontaktu']),
  c('szt-13', 'sztukateria', 'r:szt-akcesoria', 'O czym uprzedzasz klienta, który kupuje listwy?', ['że większość listew trzeba pomalować po montażu', 'że listew nie wolno malować', 'że listwy montuje się na gwoździe bez kleju', 'że akryl jest zbędny']),
  c('szt-14', 'sztukateria', 'r:szt-elementy', 'Do czego służy listwa oświetleniowa?', ['do ukrycia taśmy LED i oświetlenia pośredniego', 'do maskowania kabli przy podłodze', 'do mocowania karnisza', 'do podziału ściany na pola']),
  c('szt-15', 'sztukateria', 'r:szt-elementy', 'Czym jest rozeta sufitowa?', ['ozdobą wokół punktu oświetleniowego', 'listwą łączącą ścianę z sufitem', 'ramą na tapetę', 'narożnikiem listwy przypodłogowej']),
  c('szt-16', 'sztukateria', 'r:szt-akcesoria', 'Ściany klienta są nierówne. Co proponujesz przy listwach?', ['listwy elastyczne albo szpachlowanie', 'najtwardszą listwę, bo się dopasuje', 'rezygnację ze sztukaterii', 'grubszą warstwę farby']),
  m('szt-17', 'sztukateria', 'r:szt-marki', 'Które marki sztukaterii mamy w WallDecor?', ['Orac Decor', 'Mardom Decor', 'NMC'], ['Novacolor', 'Benjamin Moore']),
  c('szt-18', 'sztukateria', 'r:szt-akcesoria', 'Ile klejów wskazujesz przy sztukaterii i do czego?', ['trzy: do montażu, do łączeń i do wypełnień', 'jeden uniwersalny', 'dwa: do montażu i do tapet', 'żadnego, klient dobiera sam']),
  c('szt-19', 'sztukateria', 'r:szt-elementy', 'Do czego służą listwy ścienne i ramy?', ['dzielą ścianę na pola i tworzą ramy na tapetę lub farbę', 'zakrywają styk ściany z podłogą', 'ukrywają taśmę LED', 'wzmacniają narożniki']),
  s('szt-20', 'sztukateria', 'r:pytania-przed-propozycja', 'Klientka remontuje salon w kamienicy i chce „coś klasycznego, ale nie przesadzonego”. Od czego zaczynasz?', ['od pytań o styl mebli, stan ścian i budżet', 'od pokazania najdroższego gzymsu', 'od wyliczenia metrów', 'od rabatu']),

  // ─── Q2. Farby dekoracyjne ─────────────────────────────────────────────────
  c('fd-01', 'farby-dekoracyjne', 'r:fd-efekty', 'Na jakim podłożu farba metaliczna wymaga szczególnej uwagi?', ['na nierównym, bo każda nierówność będzie widoczna', 'na chropowatym, bo lepiej się trzyma', 'na żadnym', 'tylko na płycie g-k']),
  c('fd-02', 'farby-dekoracyjne', 'r:fd-technika', 'Co zawsze sprawdzasz, sprzedając farbę dekoracyjną?', ['kto będzie nakładał, jaki grunt i jakie zabezpieczenie', 'tylko kolor', 'tylko cenę', 'tylko wydajność']),
  s('fd-03', 'farby-dekoracyjne', 'r:fd-technika', 'Klient chce efekt betonu, ale nie ma wykonawcy i sam nie maluje. Co zaproponujesz?', ['pokażesz efekt na próbniku, wyjaśnisz rolę wykonawcy i zaproponujesz alternatywę, np. tapetę z efektem betonu', 'sprzedasz farbę i życzysz powodzenia', 'odmówisz', 'polecisz zwykłą szarą farbę bez komentarza']),
  c('fd-04', 'farby-dekoracyjne', 'r:fd-efekty', 'Który efekt najlepiej pasuje do subtelnej, eleganckiej sypialni?', ['jedwab lub zamsz', 'metaliczny złoty na całej ścianie', 'surowy beton', 'farba tablicowa']),
  c('fd-05', 'farby-dekoracyjne', 'r:fd-efekty', 'Czego wymaga efekt betonu lub kamienia?', ['specjalnego gruntu i nakładania pacą', 'tylko wałka i jednej warstwy', 'podłoża z płytek', 'lakieru zamiast gruntu']),
  c('fd-06', 'farby-dekoracyjne', 'r:fd-efekty', 'Co wyróżnia stiuk wenecki?', ['wieloetapowa aplikacja i doświadczony wykonawca', 'nakłada go każdy w godzinę', 'jest matowy i szorstki', 'nie wymaga gruntu']),
  c('fd-07', 'farby-dekoracyjne', 'r:fd-efekty', 'Jaki efekt dają farby wapienne?', ['przecierany, żywy, matowy', 'lustrzany połysk', 'metaliczny', 'gładki jak lakier']),
  c('fd-08', 'farby-dekoracyjne', 'r:fd-grunt-zabezpieczenie', 'Gdzie szczególnie przypominasz o zabezpieczeniu woskiem albo lakierem?', ['w kuchni i łazience', 'w sypialni', 'na suficie', 'nigdzie, to zbędne']),
  c('fd-09', 'farby-dekoracyjne', 'r:fd-grunt-zabezpieczenie', 'Skąd bierzesz zużycie farby dekoracyjnej?', ['z karty technicznej, z uwzględnieniem liczby warstw', 'z pamięci', 'zawsze 1 litr na 10 m²', 'od klienta']),
  c('fd-10', 'farby-dekoracyjne', 'r:fd-marki', 'Jakiej marki są farby dekoracyjne w WallDecor?', ['Novacolor', 'Benjamin Moore', 'Orac Decor', 'Casamance']),
  c('fd-11', 'farby-dekoracyjne', 'r:fd-marki', 'Gdzie klient może zobaczyć kolory Novacolor?', ['tylko w salonie', 'w próbce wysyłanej do paczkomatu', 'wyłącznie na stronie', 'u wykonawcy']),
  c('fd-12', 'farby-dekoracyjne', 'r:fd-technika', 'Jak pokazujesz klientowi efekt farby dekoracyjnej?', ['na próbniku, a najlepiej na próbce na płycie', 'na zdjęciu w telefonie', 'opisujesz go słowami', 'na puszce']),
  m('fd-13', 'farby-dekoracyjne', 'r:fd-grunt-zabezpieczenie', 'Co powinno znaleźć się w zamówieniu razem z farbą dekoracyjną?', ['grunt', 'narzędzia', 'zabezpieczenie (wosk lub lakier)'], ['klej do tapet', 'akryl do listew']),
  c('fd-14', 'farby-dekoracyjne', 'r:fd-efekty', 'Gdzie polecisz farbę metaliczną lub perłową?', ['na ścianę akcentową i niewielkie powierzchnie', 'na wszystkie ściany korytarza', 'na sufit w łazience', 'na nierówną ścianę do zamaskowania']),
  c('fd-15', 'farby-dekoracyjne', 'r:fd-efekty', 'Czym są lazury i glazury dekoracyjne?', ['półprzezroczystymi warstwami na bazie farby', 'grubym tynkiem', 'klejem do tapet', 'gruntem pod mikrocement']),
  m('fd-16', 'farby-dekoracyjne', 'r:fd-marki', 'Które nazwy to efekty Novacolor z naszej oferty?', ['Africa', 'Dune', 'Ruston'], ['Aura', 'Regal Select']),

  // ─── Q3. Tynki i mikrocement ───────────────────────────────────────────────
  c('ty-01', 'tynki', 'r:ty-rodzaje', 'Który tynk jest tradycyjnie stosowany w strefach mokrych i jest wodoodporny po obróbce?', ['tadelakt', 'gliniany', 'gipsowy', 'baranek akrylowy']),
  c('ty-02', 'tynki', 'r:ty-tynk-vs-farba', 'Czym różni się tynk dekoracyjny od farby dekoracyjnej?', ['tynk tworzy grubszą warstwę z prawdziwą fakturą, farba to cienka powłoka', 'niczym', 'tynk zawsze jest tańszy', 'farba jest trwalsza']),
  s('ty-03', 'tynki', 'r:ty-system', 'Klientka chce mikrocement na podłogę i ściany łazienki i planuje zrobić to sama. Co doradzisz?', ['wyjaśnisz, że to system (grunt, warstwy, lakier) wymagający fachowego wykonawcy', 'sprzedasz sam mikrocement', 'polecisz tynk gliniany', 'odradzisz łazienkę bez płytek']),
  c('ty-04', 'tynki', 'r:ty-rodzaje', 'Gdzie nie polecisz tynku glinianego bez zabezpieczenia?', ['w strefie prysznica', 'w sypialni', 'w salonie', 'w gabinecie']),
  c('ty-05', 'tynki', 'r:ty-podloze', 'O co zawsze pytasz przed doborem tynku?', ['o podłoże i wilgotność pomieszczenia', 'o kolor mebli', 'o markę farby na suficie', 'o nic']),
  c('ty-06', 'tynki', 'r:ty-rodzaje', 'Gdzie można stosować mikrocement?', ['na ścianach, podłogach, blatach i w łazienkach', 'tylko na sufitach', 'tylko na elewacji', 'wyłącznie na meblach']),
  c('ty-07', 'tynki', 'r:ty-rodzaje', 'Klient chce jednego materiału na ściany i podłogę łazienki. Który wybierzesz?', ['mikrocement', 'tadelakt', 'tynk gliniany', 'farbę wapienną']),
  m('ty-08', 'tynki', 'r:ty-system', 'Co wchodzi w system mikrocementu?', ['grunt', 'siatka', 'lakier'], ['klej do tapet', 'akryl do listew']),
  c('ty-09', 'tynki', 'r:ty-podloze', 'Jak liczysz zużycie tynku?', ['w kg/m² według karty technicznej i grubości warstwy', 'w litrach na dwie warstwy', 'w rolkach', 'na oko, z doświadczenia']),
  c('ty-10', 'tynki', 'r:ty-rodzaje', 'Co wyróżnia tynk gliniany?', ['reguluje wilgotność i daje ciepły wygląd', 'jest wodoodporny', 'ma lustrzany połysk', 'nadaje się na podłogi']),
  c('ty-11', 'tynki', 'r:ty-rodzaje', 'Tynk akrylowy a silikonowy: który jest bardziej odporny na zabrudzenia?', ['silikonowy', 'akrylowy', 'oba tak samo', 'żaden']),
  n('ty-12', 'tynki', 'tynki-probka-efektu', 'Ile kosztuje próbka efektu tynku (kwota brutto)?', 'value', 'zł'),
  c('ty-13', 'tynki', 'r:tynki-okna-drzwi', 'Wyceniasz tynk z wykonaniem. Co robisz z powierzchnią okien i drzwi?', ['nie odliczasz jej i piszesz to w wycenie', 'odliczasz w całości', 'odliczasz połowę', 'pomijasz temat']),
  c('ty-14', 'tynki', 'r:tynki-wycena-wstepna', 'Klient pyta o grubość warstwy i przygotowanie podłoża pod mikrocement. Co robisz?', ['przekazujesz pytanie wykonawcy albo producentowi i wracasz z odpowiedzią', 'podajesz wartość z pamięci', 'odsyłasz klienta do internetu', 'pomijasz pytanie']),
  c('ty-15', 'tynki', 'r:tynki-wycena-wstepna', 'Jak nazywasz wycenę tynku z wykonaniem przed obejrzeniem ścian przez wykonawcę?', ['wstępną', 'ostateczną', 'gwarantowaną', 'promocyjną']),
  m('ty-16', 'tynki', 'r:ty-marki', 'Które produkty Novacolor to tynki lub mikrocement z naszej oferty?', ['Marmorino KS', 'Archi+ Concrete', 'Wall2Floor'], ['Regal Select', 'Ceiling Paint']),

  // ─── Q4. Farby ścienne ─────────────────────────────────────────────────────
  c('fs-01', 'farby-scienne', 'r:fs-klasy-szorowania', 'Która klasa odporności na szorowanie na mokro (PN-EN 13300) jest najwyższa?', ['klasa 1', 'klasa 5', 'klasa 3', 'klasa 4']),
  c('fs-02', 'farby-scienne', 'r:fs-dobor', 'Klient maluje korytarz i pokój dziecka. Co polecisz?', ['farbę o wysokiej odporności na szorowanie (np. ceramiczną)', 'farbę sufitową', 'najtańszą farbę matową', 'farbę tablicową na wszystkie ściany']),
  n('fs-03', 'farby-scienne', 'fs-wyliczenie', 'Ściany mają 40 m², farba ma wydajność 10 m²/l przy jednej warstwie. Ile litrów potrzeba?', '40 * value / 10', 'l'),
  c('fs-04', 'farby-scienne', 'r:fs-grunt-tester', 'Klient zmienia kolor z ciemnego granatu na biel. Co dodasz do propozycji?', ['grunt lub farbę podkładową o dobrym kryciu', 'nic', 'lakier', 'klej']),
  c('fs-05', 'farby-scienne', 'r:fs-polysk', 'Który stopień połysku najlepiej ukrywa nierówności ściany?', ['głęboki mat lub mat', 'połysk', 'satyna', 'półpołysk']),
  n('fs-06', 'farby-scienne', 'fs-wyliczenie', 'Do pomalowania jest 60 m², wydajność farby to 12 m²/l. Ile litrów liczysz?', '60 * value / 12', 'l'),
  n('fs-07', 'farby-scienne', 'fs-wyliczenie', 'Ile warstw zawsze przyjmujesz w wyliczeniu farby?', 'value', 'warstwy'),
  n('fs-08', 'farby-scienne', 'fs-odpornosc', 'Po ilu dniach powłoka farby osiąga pełną odporność?', 'value', 'dni'),
  c('fs-09', 'farby-scienne', 'r:farby-bm-mieszanie', 'W którym salonie stoi mieszalnik farb Benjamin Moore?', ['na Puławskiej', 'na Jagiellońskiej', 'w obu salonach', 'u producenta']),
  n('fs-10', 'farby-scienne', 'farby-bm-mieszanie', 'Ile minut najdłużej trwa zabarwienie jednej puszki farby?', 'valueTo', 'min'),
  c('fs-11', 'farby-scienne', 'r:farby-bm-mieszanie', 'Klient zamawia telefonicznie farbę w kolorze z wzornika. Czego wymagasz?', ['przedpłaty, bo to produkt barwiony pod klienta', 'niczego, płaci przy odbiorze', 'zaliczki 10%', 'wizyty w salonie']),
  c('fs-12', 'farby-scienne', 'r:zwroty-wylaczenia', 'Klient chce zwrócić farbę zmieszaną na jego kolor. Co odpowiadasz?', ['farba mieszana na kolor nie podlega zwrotowi', 'przyjmujesz zwrot w 14 dni', 'wymieniasz na inny kolor', 'zwracasz połowę kwoty']),
  n('fs-13', 'farby-scienne', 'probka-bm', 'Ile kosztuje próbka koloru Benjamin Moore?', 'value', 'zł'),
  c('fs-14', 'farby-scienne', 'r:fs-grunt-tester', 'Jak pokazujesz klientowi kolor farby przed zakupem?', ['na dużej próbce albo testerze', 'tylko na małym wzorniku', 'na ekranie telefonu', 'opisem słownym']),
  c('fs-15', 'farby-scienne', 'r:fs-polysk', 'Gdzie sprawdzą się półmat i satyna?', ['w kuchniach, łazienkach i na stolarce', 'na sufitach', 'na nierównych ścianach salonu', 'nigdzie']),
  c('fs-16', 'farby-scienne', 'r:fs-marki', 'Która linia Benjamin Moore jest przeznaczona do łazienek?', ['Aura Bath & Spa', 'Ceiling Paint', 'Advance', 'Ultra Spec']),
  m('fs-17', 'farby-scienne', 'r:fs-marki', 'Które produkty Benjamin Moore to grunty?', ['Fresh Start', 'STIX'], ['Advance', 'Ben']),
  c('fs-18', 'farby-scienne', 'r:fs-klasy-szorowania', 'Jaka klasa odporności na szorowanie wystarczy w sypialni?', ['klasa 2–3', 'wyłącznie klasa 1', 'klasa 5', 'klasa nie ma znaczenia w żadnym pomieszczeniu']),

  // ─── Q5. Tapety i fototapety ───────────────────────────────────────────────
  c('tap-01', 'tapety', 'r:tap-rodzaje', 'Która tapeta jest najłatwiejsza do samodzielnego montażu (klej na ścianę)?', ['flizelinowa', 'papierowa', 'trawiasta naturalna', 'jedwabna na papierze']),
  c('tap-02', 'tapety', 'r:tap-wyliczenie-rolek', 'Co oznacza raport wzoru?', ['długość powtórzenia wzoru, którą trzeba uwzględnić przy wyliczeniu', 'grubość tapety', 'numer partii', 'kolor tła']),
  c('tap-03', 'tapety', 'r:tap-jedna-partia', 'Dlaczego zamawiamy wszystkie rolki z jednej partii?', ['żeby nie było różnic odcienia między pasami', 'bo są tańsze', 'bo tak wymaga kurier', 'nie ma to znaczenia']),
  s('tap-04', 'tapety', 'r:tap-rodzaje', 'Klient chce tapetę do kuchni przy stole. Co polecisz?', ['tapetę winylową, zmywalną', 'tapetę jedwabną', 'tapetę papierową', 'tapetę trawiastą']),
  n('tap-05', 'tapety', 'tap-wyliczenie-rolek', 'Ściana ma 3,6 m szerokości i 2,6 m wysokości. Rolka ma 0,53 m szerokości i 10 m długości, raport 64 cm, zapas na docięcie 10 cm. Ile rolek potrzeba?', 'ceil(ceil(3.6 / 0.53) / floor(10 / (2.6 + 0.64 + 0.1)))', 'rolki', { explanation: '3,6 ÷ 0,53 = 6,8, czyli 7 pasów. Pas: 2,6 + 0,64 + 0,1 = 3,34 m. Z rolki 10 m wychodzą 2 pasy. 7 ÷ 2 = 3,5, czyli 4 rolki.' }),
  n('tap-06', 'tapety', 'tap-wyliczenie-rolek', 'Ściana 4,20 × 2,60 m, rolka 0,53 × 10,05 m, raport 64 cm, zapas na docięcie 10 cm. Ile rolek zamawiasz?', 'ceil(ceil(4.2 / 0.53) / floor(10.05 / (2.6 + 0.64 + 0.1)))', 'rolki', { explanation: 'Pasy: 4,20 ÷ 0,53 = 7,9, czyli 8. Pas: 3,34 m. Z rolki 3 pasy. 8 ÷ 3 = 2,7, czyli 3 rolki.' }),
  c('tap-07', 'tapety', 'r:tap-wyliczenie-rolek', 'Jak zaokrąglasz liczbę pasów (szerokość ściany ÷ szerokość rolki)?', ['w górę', 'w dół', 'do najbliższej liczby', 'nie zaokrąglasz']),
  c('tap-08', 'tapety', 'r:tap-wyliczenie-rolek', 'Jak zaokrąglasz liczbę pasów z jednej rolki?', ['w dół', 'w górę', 'do najbliższej liczby', 'nie zaokrąglasz']),
  c('tap-09', 'tapety', 'r:tap-zapas', 'Czy doliczasz dodatkową rolkę „na wszelki wypadek”?', ['nie; liczymy do pełnych rolek, a gdy brakuje kilku centymetrów, decyduje klient', 'tak, zawsze jedną', 'tak, 10% rolek', 'tak, dwie przy dużym raporcie']),
  c('tap-10', 'tapety', 'r:tap-wyliczenie-rolek', 'Z czego składa się długość pasa?', ['wysokość ściany + raport wzoru + zapas na docięcie', 'sama wysokość ściany', 'wysokość ściany × 2', 'długość rolki ÷ 3']),
  n('tap-11', 'tapety', 'fototapeta-zapas', 'Ściana pod fototapetę ma 360 cm szerokości. Jaką szerokość wydruku (w cm) podajesz producentowi przy zwykłym zapasie z każdej strony?', '360 + 2 * value', 'cm'),
  c('tap-12', 'tapety', 'r:zwroty-wylaczenia', 'Czy fototapeta drukowana na wymiar podlega zwrotowi?', ['nie', 'tak, w 14 dni', 'tak, jeśli nie była rozpakowana', 'tak, za opłatą']),
  c('tap-13', 'tapety', 'p:1:7', 'Kiedy zlecasz producentowi druk fototapety na wymiar?', ['po pisemnej akceptacji kadru i wpłacie 100%', 'od razu po zapytaniu klienta', 'po telefonicznej zgodzie klienta', 'po wpłacie połowy kwoty']),
  c('tap-14', 'tapety', 'p:1:5', 'Klient ma kilka uwag do kadru fototapety. Jak je przekazujesz grafikowi?', ['zbierasz w jednym mailu i cytujesz dosłownie', 'streszczasz własnymi słowami', 'przekazujesz każdą uwagę osobno przez telefon', 'pomijasz drobne uwagi']),
  m('tap-15', 'tapety', 'r:tap-walldeco-wersje', 'Które z nazw to wersje Wall&Deco?', ['Contemporary', 'WET', 'OUT', 'Essential'], ['Aura']),
  c('tap-16', 'tapety', 'r:tap-rodzaje', 'O czym uprzedzasz klienta przy tapecie tekstylnej lub naturalnej?', ['o potrzebie doświadczonego montażysty i naturalnych różnicach odcieni między pasami', 'o tym, że można ją szorować', 'o tym, że nadaje się pod prysznic', 'o niczym']),
  c('tap-17', 'tapety', 'r:tap-rodzaje', 'Gdzie w łazience można położyć tapetę winylową?', ['poza strefą mokrą', 'pod prysznicem', 'na podłodze', 'nigdzie']),
  c('tap-18', 'tapety', 'r:tap-wyliczenie-rolek', 'Skąd bierzesz szerokość i długość rolki?', ['zawsze z katalogu, bo tapety różnią się między markami', 'przyjmujesz 0,53 × 10 m', 'pytasz klienta', 'z pamięci']),
  m('tap-19', 'tapety', 'r:tap-symbole', 'Co odczytasz z etykiety tapety?', ['raport wzoru', 'sposób klejenia', 'numer partii'], ['cenę montażu']),
  c('tap-20', 'tapety', 'r:tap-kleje', 'Klient kupuje ciężką tapetę winylową. Jaki klej dodajesz?', ['klej do tapet ciężkich lub winylowych', 'zwykły klej do papieru', 'klej montażowy do listew', 'żaden, tapeta jest samoprzylepna']),
  c('tap-21', 'tapety', 'r:tap-marki', 'Która marka to tapety obiektowe w naszej ofercie?', ['Vinylpex', 'Orac Decor', 'Camengo', 'Novacolor']),
  c('tap-22', 'tapety', 'r:wizyta-szesc-krokow', 'Klient podaje wymiary ściany „na oko”. Co robisz?', ['uprzedzasz o ryzyku i prosisz o dokładny pomiar', 'liczysz rolki i przyjmujesz zamówienie', 'doliczasz dwie rolki', 'odmawiasz wyceny']),
  c('tap-23', 'tapety', 'r:tap-marki', 'Gdzie sprawdzasz, które wzorniki i kolekcje tapet są w salonie?', ['w Bibliotece wzorników w aplikacji', 'na liście w Encyklopedii', 'w IdoSell', 'u producenta']),

  // ─── Q6. Tkaniny ───────────────────────────────────────────────────────────
  c('tk-01', 'tkaniny', 'r:tk-parametry', 'Co mierzy test Martindale?', ['odporność tkaniny na ścieranie', 'trudnopalność', 'odporność na światło', 'gramaturę']),
  m('tk-02', 'tkaniny', 'r:tk-obiekt', 'Klient potrzebuje tkaniny obiciowej do krzeseł w restauracji. Co musisz sprawdzić?', ['wymagania trudnopalności', 'wysoką ścieralność', 'łatwość czyszczenia'], ['czy tkanina jest z lnu']),
  c('tk-03', 'tkaniny', 'r:tk-zaslonowe', 'Klientka chce spać do 8:00, a słońce wpada o 5:00. Co polecisz?', ['blackout', 'woal', 'dimout', 'firanę']),
  n('tk-04', 'tkaniny', 'tk-wyliczenie-zaslon', 'Karnisz ma 2 m szerokości. Ile metrów szerokości tkaniny liczysz przy najmniejszym współczynniku marszczenia?', '2 * value', 'm'),
  c('tk-05', 'tkaniny', 'r:tk-zaslonowe', 'O czym uprzedzasz klienta przy zasłonach z lnu?', ['o możliwej kurczliwości przy praniu i gnieceniu się', 'o trudnopalności', 'o zmianie koloru po tygodniu', 'o niczym']),
  n('tk-06', 'tkaniny', 'tk-wyliczenie-zaslon', 'Karnisz ma 3 m. Ile metrów szerokości tkaniny liczysz przy największym współczynniku marszczenia?', '3 * valueTo', 'm', { tolerance: 0.01 }),
  c('tk-07', 'tkaniny', 'r:tk-zaslonowe', 'Kiedy polecisz dimout?', ['w salonie, gdy chcemy ograniczyć światło bez pełnego zaciemnienia', 'gdy klient chce spać przy pełnym słońcu', 'gdy potrzebna jest trudnopalność', 'zamiast firany w łazience']),
  c('tk-08', 'tkaniny', 'r:tk-wyliczenie-zaslon', 'Co daje tkanina o szerokości 280–300 cm?', ['można szyć „na wysokość”, bez łączeń', 'nie wymaga obszycia', 'nie wymaga marszczenia', 'jest zawsze trudnopalna']),
  c('tk-09', 'tkaniny', 'r:tk-scieralnosc', 'Klient pyta o ścieralność tkaniny Casamance. Skąd bierzesz odpowiedź?', ['sprawdzasz u producenta, bo karty jej nie podają', 'podajesz 20 tys. cykli', 'z etykiety próbnika', 'z pamięci']),
  m('tk-10', 'tkaniny', 'r:tk-marki', 'Które marki tkanin mamy w WallDecor?', ['Casamance', 'Camengo'], ['Orac Decor', 'Novacolor']),
  n('tk-11', 'tkaniny', 'vat-tkaniny', 'Jaką stawkę VAT (w procentach) mają tkaniny i szycie dla klienta prywatnego?', 'value', '%'),
  c('tk-12', 'tkaniny', 'r:zwroty-wylaczenia', 'Klient chce zwrócić tkaninę uciętą z metra. Co odpowiadasz?', ['tkaniny cięte z metra nie podlegają zwrotowi', 'przyjmujesz zwrot w 14 dni', 'zwracasz połowę kwoty', 'wymieniasz na inną']),
  c('tk-13', 'tkaniny', 'r:tk-parametry', 'Jaka ścieralność jest zwykle potrzebna na sofę używaną na co dzień?', ['ok. 20–25 tys. cykli i więcej, zawsze według karty producenta', 'wystarczy 5 tys. cykli', 'ścieralność nie ma znaczenia', 'dokładnie 100 tys. cykli']),
  c('tk-14', 'tkaniny', 'r:tk-parametry', 'W skali pillingu 1–5 która wartość jest najlepsza?', ['5', '1', '3', 'skala nie ma kierunku']),
  c('tk-15', 'tkaniny', 'r:tk-parametry', 'Mebel stanie przy dużym oknie. Na który parametr zwracasz uwagę?', ['na wyższą odporność na światło', 'na niższy pilling', 'na szerokość beli', 'na współczynnik marszczenia']),
  s('tk-16', 'tkaniny', 'r:tk-parametry', 'Rodzina z psem wybiera na sofę delikatny welur z wiskozy. Co robisz?', ['omawiasz ryzyko i proponujesz tkaninę o wysokiej ścieralności, łatwą w czyszczeniu', 'przyjmujesz zamówienie bez komentarza', 'odmawiasz sprzedaży', 'proponujesz blackout']),
  c('tk-17', 'tkaniny', 'r:tk-wyliczenie-zaslon', 'Jak liczysz długość zasłony?', ['wysokość od karnisza do podłogi plus obszycie górą i dołem', 'sama wysokość okna', 'szerokość karnisza × 2', 'wysokość pomieszczenia minus 10 cm']),
  c('tk-18', 'tkaniny', 'r:okna-wycena', 'Jaki realny termin podajesz na zasłony z szyciem i montażem?', ['ok. miesiąca od wpłaty', '2–3 dni robocze', 'tydzień od zapytania', 'pół roku']),

  // ─── Q7. Scenariusze łączone ───────────────────────────────────────────────
  s('sc-01', 'scenariusze', 'r:sc-kolejnosc-prac', 'Jaka jest właściwa kolejność prac w remoncie salonu?', ['sztukateria i tynki, malowanie, tapeta, na końcu zasłony', 'tapeta, sztukateria, malowanie', 'malowanie, tapeta, sztukateria', 'kolejność nie ma znaczenia']),
  s('sc-02', 'scenariusze', 'r:sc-obiekt', 'Architektka zamawia tapetę i zasłony do hotelu. Co sprawdzasz w pierwszej kolejności?', ['wymagania obiektowe (trudnopalność, odporność), dostępność większych ilości i przypisanie zamówienia do architektki', 'tylko kolory', 'tylko cenę', 'czy hotel ma parking']),
  s('sc-03', 'scenariusze', 'r:sc-jedna-oferta', 'Klient odnawia salon w kamienicy (3,3 m): „elegancko, klasycznie, ale nie jak w muzeum”. Która propozycja jest kompletna?', ['gzyms i rozeta, ramy ścienne, farba matowa o dobrej odporności, tapeta w ramach, zasłony; kolejność prac i jedna oferta', 'sama tapeta na wszystkie ściany', 'gzyms z polistyrenu i farba sufitowa', 'trzy osobne oferty bez kolejności prac']),
  s('sc-04', 'scenariusze', 'r:tk-zaslonowe', 'Klientka chce sypialnię „jak w dobrym hotelu: ciemniej, przytulnie”. Jakie zasłony proponujesz?', ['blackout i woal', 'sam woal', 'firanę', 'zasłonę dekoracyjną z lnu bez podszewki']),
  s('sc-05', 'scenariusze', 'r:ty-system', 'Klient nie chce płytek w łazience: „coś nowoczesnego, bez fug”. Co proponujesz?', ['mikrocement lub tadelakt w strefie mokrej z pełnym systemem i fachowym wykonawcą, a poza nią farbę łazienkową lub tapetę winylową', 'tynk gliniany pod prysznicem', 'tapetę tekstylną w strefie prysznica', 'farbę matową o niskiej odporności']),
  s('sc-06', 'scenariusze', 'r:fs-dobor', 'Pokój dla 4-latka: „wesoło, ale trwale”. Która propozycja pasuje?', ['fototapeta zmywalna na jedną ścianę, farba o wysokiej klasie odporności na szorowanie, zasłony blackout', 'tapeta jedwabna i farba sufitowa', 'tynk gliniany i woal', 'farba metaliczna na wszystkie ściany']),
  s('sc-07', 'scenariusze', 'r:sc-kolejnosc-prac', 'Klient chce najpierw położyć tapetę, a sztukaterię zamontować później. Co mówisz?', ['że sztukaterię montuje się przed malowaniem i tapetą', 'że kolejność nie ma znaczenia', 'że tapeta idzie zawsze pierwsza', 'że zasłony trzeba powiesić przed malowaniem']),
  s('sc-08', 'scenariusze', 'r:sc-jedna-oferta', 'Klient wybiera sztukaterię, farbę i tapetę do jednego pokoju. Jak przygotowujesz ofertę?', ['jedną ofertę z podziałem na etapy, w wersji podstawowej i rozszerzonej', 'trzy osobne oferty', 'tylko ofertę na najdroższą kategorię', 'ustnie, bez dokumentu']),
  s('sc-09', 'scenariusze', 'r:sc-spojnosc', 'Jak dobierasz kolor farby do wybranej tapety?', ['na przykład z koloru tła wzoru', 'zawsze biały', 'kontrastowy bez sprawdzania', 'nie dobierasz, to sprawa klienta']),
  m('sc-10', 'scenariusze', 'r:sc-kompletnosc', 'Co sprawdzasz, zanim zamkniesz propozycję łączącą kilka kategorii?', ['grunty', 'kleje i akryle', 'zapas materiału'], ['czy da się od razu dać rabat'], { scenario: true }),

  // ─── Zasady firmy i rola ───────────────────────────────────────────────────
  c('og-01', 'zasady-ogolne', 'r:piec-zasad', 'Które zdanie jest jedną z pięciu zasad obsługi?', ['Najpierw pytaj, potem proponuj', 'Najpierw rabat, potem rozmowa', 'Klient ma zawsze rację', 'Termin podaj od razu, sprawdzisz później']),
  c('og-02', 'zasady-ogolne', 'r:rola-zakres', 'Czy do Twoich zadań należy pozyskiwanie nowych biur projektowych?', ['nie; obsługujesz architektów, ale nie pozyskujesz nowych biur', 'tak, to główne zadanie', 'tak, w tygodniu 5', 'tylko na Jagiellońskiej']),
  c('og-03', 'zasady-ogolne', 'r:salony-godziny', 'W jakich godzinach salony są otwarte w sobotę?', ['11–14', '11–19', '10–16', 'są zamknięte']),
  c('og-04', 'zasady-ogolne', 'r:idosell-dostep', 'W czasie wdrożenia trzeba zmienić status zamówienia w IdoSell. Co robisz?', ['prosisz o to obecnego doradcę, bo masz tylko podgląd', 'zmieniasz samodzielnie', 'prosisz klienta', 'piszesz do IdoSell']),
  n('og-05', 'zasady-ogolne', 'wdrozenie-prog-koncowy', 'Jaki próg (w procentach) zalicza quiz końcowy?', 'value', '%'),
  n('og-06', 'zasady-ogolne', 'wdrozenie-prog-quizow', 'Jaki próg (w procentach) zalicza quiz produktowy i sprawdzian z zasad?', 'value', '%'),
  c('og-07', 'zasady-ogolne', 'r:zastepstwo', 'Doradca z Puławskiej jest nieobecny. Kto rozdziela jego otwarte wątki?', ['kierownik salonu', 'nikt, czekają na powrót', 'klient', 'osoba, która pierwsza zajrzy do skrzynki']),
  c('og-08', 'zasady-ogolne', 'r:notatki-crm', 'Gdzie do czasu CRM ustawiasz przypomnienie o kontakcie z klientem?', ['we własnym kalendarzu', 'w arkuszu decyzji', 'w IdoSell', 'nigdzie']),
  c('og-09', 'zasady-ogolne', 'r:czego-nie-robimy', 'Klient pyta o termin dostawy. Skąd bierzesz odpowiedź?', ['z danych dostawcy w aplikacji albo od dostawcy', 'z pamięci', 'podajesz najkrótszy możliwy', 'z poprzedniego zamówienia']),
  c('og-10', 'zasady-ogolne', 'r:decyzje-ponad-uprawnienia', 'Klient z Jagiellońskiej żąda zwrotu pieniędzy. Komu przekazujesz sprawę?', ['Piotrowi', 'kierownikowi Puławskiej', 'dostawcy', 'nikomu, decydujesz samodzielnie']),

  // ─── Klient w salonie i telefon ────────────────────────────────────────────
  n('st-01', 'salon-telefon', 'pytania-przed-propozycja', 'Ile pytań najmniej zadajesz, zanim cokolwiek pokażesz klientowi?', 'value', 'pytania'),
  n('st-02', 'salon-telefon', 'lead-telefon', 'W ciągu ilu godzin dzwonisz do osoby, która zostawiła zgłoszenie w godzinach otwarcia?', 'value', 'godz.'),
  n('st-03', 'salon-telefon', 'followup-po-wizycie', 'Po ilu dniach odzywasz się do klienta, który był w salonie i nie kupił?', 'value', 'dni'),
  n('st-04', 'salon-telefon', 'followup-po-probce', 'Najpóźniej po ilu dniach od dostawy próbki dzwonisz do klienta?', 'valueTo', 'dni'),
  n('st-05', 'salon-telefon', 'lead-proby-kontaktu', 'Ile prób kontaktu podejmujesz, zanim zamkniesz zgłoszenie?', 'value', 'próby'),
  n('st-06', 'salon-telefon', 'konsultacja', 'Ile minut najdłużej trwa konsultacja w salonie?', 'valueTo', 'min'),
  c('st-07', 'salon-telefon', 'r:konsultacja', 'Czy konsultacja w salonie jest płatna?', ['nie, jest bezpłatna w obu salonach', 'tak, 150 zł', 'bezpłatna tylko na Puławskiej', 'płatna po 30 minutach']),
  c('st-08', 'salon-telefon', 'r:wizyta-szesc-krokow', 'Jak witasz klienta, który wchodzi do salonu?', ['dajesz informację i zaproszenie, zamiast pytać „W czym mogę pomóc?”', 'czekasz, aż sam podejdzie', 'pytasz o budżet', 'od razu pokazujesz nowości']),
  c('st-09', 'salon-telefon', 'r:wizyta-szesc-krokow', 'Kiedy pytasz klienta o budżet?', ['po rozmowie o wnętrzu', 'w pierwszym zdaniu', 'nigdy', 'dopiero przy kasie']),
  c('st-10', 'salon-telefon', 'r:telefon-ceny', 'Klient dzwoni i pyta tylko o cenę. Co robisz?', ['wyjaśniasz, od czego zależy, pytasz o wymiar ściany i proponujesz konsultację', 'podajesz cenę z pamięci', 'obiecujesz rabat', 'odsyłasz do konkurencji']),
  c('st-11', 'salon-telefon', 'r:czeste-sytuacje-salon', 'Obsługujesz klienta, wchodzi drugi. Co robisz?', ['przepraszasz obsługiwanego, witasz nowego, mówisz, kiedy podejdziesz, i wskazujesz coś do obejrzenia', 'ignorujesz nowego do końca rozmowy', 'zostawiasz pierwszego klienta', 'prosisz nowego o przyjście jutro']),
  c('st-12', 'salon-telefon', 'r:czeste-sytuacje-salon', 'Klient mówi „muszę się zastanowić”. Co robisz?', ['dopytujesz, czego brakuje, proponujesz próbkę i termin telefonu', 'proponujesz rabat', 'żegnasz się', 'wysyłasz trzy maile tego samego dnia']),
  c('st-13', 'salon-telefon', 'r:lead-poza-godzinami', 'Zgłoszenie przyszło o 22:00. Kiedy dzwonisz?', ['następnego dnia, do godziny po otwarciu salonu', 'od razu', 'po trzech dniach', 'czekasz, aż klient zadzwoni']),

  // ─── Cena i rabaty ─────────────────────────────────────────────────────────
  n('cr-01', 'cena-rabaty', 'rabat-limit-doradcy', 'Do ilu procent rabatu możesz dać samodzielnie?', 'value', '%'),
  n('cr-02', 'cena-rabaty', 'rabat-limit-doradcy', 'Klient zamawia za 4000 zł i prosi o rabat. Ile złotych najwyżej możesz dać samodzielnie?', '4000 * value / 100', 'zł'),
  n('cr-03', 'cena-rabaty', 'rabat-prog-zamowienia', 'Od jakiej wartości zamówienia (w zł) rabat w ogóle wchodzi w grę?', 'value', 'zł'),
  n('cr-04', 'cena-rabaty', 'cena-wyrownanie-samodzielnie', 'Do jakiej różnicy ceny (w procentach) wyrównujesz cenę z internetu samodzielnie?', 'value', '%'),
  n('cr-05', 'cena-rabaty', 'cena-wyrownanie-granica', 'Powyżej jakiej różnicy ceny (w procentach) w ogóle nie wyrównujemy?', 'value', '%'),
  c('cr-06', 'cena-rabaty', 'p:14:2', 'Zamówienie ma wartość 2000 zł, klient prosi o 5% rabatu. Co robisz?', ['nie dajesz rabatu samodzielnie; poniżej progu decyduje przełożony', 'dajesz 5%', 'dajesz 10%', 'dajesz 2,5%']),
  c('cr-07', 'cena-rabaty', 'r:rabat-pierwsza-oferta', 'Jaki rabat zawiera pierwsza oferta?', ['żadnego', '5% na zachętę', '10%', 'zależy od nastroju klienta']),
  c('cr-08', 'cena-rabaty', 'r:rabat-ilosciowy', 'Klient kupuje 10 rolek i pyta o rabat ilościowy. Co odpowiadasz?', ['stałego rabatu ilościowego nie ma', '10% od 10 rolek', '5% od 5 rolek', 'jedna rolka gratis']),
  c('cr-09', 'cena-rabaty', 'r:cena-wyrownanie-samodzielnie', 'Klient mówi „w internecie jest taniej”. Jaki jest pierwszy krok?', ['prosisz o link i sprawdzasz, czy to ten sam produkt, kolor, ilość i dostawa', 'od razu wyrównujesz cenę', 'odmawiasz', 'dajesz 10% rabatu']),
  c('cr-10', 'cena-rabaty', 'r:cena-wyrownanie-granica', 'Zamówienie na 5000 zł, konkurencja jest tańsza o 15%. Kto decyduje o wyrównaniu?', ['Piotr, po sprawdzeniu opłacalności', 'Ty samodzielnie', 'nikt, nie wyrównujemy', 'klient']),
  c('cr-11', 'cena-rabaty', 'r:rabat-ponad-limit', 'Na Puławskiej klient prosi o 15% rabatu. Do kogo idziesz najpierw?', ['do kierownika salonu (Aleksandry), potem do Piotra', 'od razu do Piotra', 'do dostawcy', 'do nikogo, dajesz rabat']),
  c('cr-12', 'cena-rabaty', 'r:klient-drogo', 'Klient mówi „drogo”. Jaka jest pierwsza reakcja?', ['dopytujesz, z czym porównuje i czy chodzi o cenę rolki, czy o koszt całej ściany', 'proponujesz rabat', 'pokazujesz najtańszy produkt', 'kończysz rozmowę']),
  c('cr-13', 'cena-rabaty', 'p:14:3', 'Z czym wiążesz rabat w ofercie?', ['z terminem płatności', 'z liczbą wizyt klienta', 'z opinią w internecie', 'z niczym']),
  c('cr-14', 'cena-rabaty', 'r:promocje', 'Klient pyta o promocję Black Week, o której nic nie wiesz. Co odpowiadasz?', ['obowiązują tylko promocje ogłoszone przez Piotra', 'dajesz 20%', 'obiecujesz promocję za tydzień', 'pomijasz pytanie']),
  c('cr-15', 'cena-rabaty', 'p:14:4', 'Klient pyta mailem o rabat, którego nie możesz dać. Co robisz?', ['odpowiadasz, także odmownie', 'pomijasz to pytanie w odpowiedzi', 'czekasz, aż zapyta drugi raz', 'przekazujesz dostawcy']),

  // ─── Maile i oferty ────────────────────────────────────────────────────────
  n('mo-01', 'maile-oferty', 'oferta-waznosc', 'Ile dni jest ważna oferta?', 'value', 'dni'),
  n('mo-02', 'maile-oferty', 'oferta-przypomnienie', 'Po ilu dniach bez odpowiedzi wysyłasz przypomnienie o ofercie?', 'value', 'dni'),
  c('mo-03', 'maile-oferty', 'r:mail-czas-odpowiedzi', 'W jakim czasie odpowiadasz na maila klienta?', ['do końca dnia roboczego, wyjątkowo następnego', 'w ciągu tygodnia', 'w ciągu godziny', 'gdy znajdziesz chwilę']),
  c('mo-04', 'maile-oferty', 'r:oferta-brutto', 'Jakie kwoty podajesz w ofercie klientowi prywatnemu?', ['brutto, z oznaczeniem przy każdej kwocie', 'netto', 'bez oznaczenia', 'netto i osobno VAT na końcu']),
  c('mo-05', 'maile-oferty', 'r:oferta-wersja', 'Jak oznaczasz poprawioną wycenę?', ['dopiskiem „wersja 2” i datą', 'wysyłasz bez oznaczenia', 'kasujesz poprzednią i nic nie piszesz', 'dopiskiem „pilne”']),
  m('mo-06', 'maile-oferty', 'r:proforma-lista-kontrolna', 'Co sprawdzasz przed wysłaniem proformy?', ['dane klienta i ilości', 'ceny i stawkę VAT', 'wymiary'], ['opinie o kliencie w internecie']),
  c('mo-07', 'maile-oferty', 'r:mail-prowadzenie-watku', 'Kto prowadzi wątek we wspólnej skrzynce?', ['osoba, która pierwsza odpisała, do końca sprawy', 'każdy, kto akurat ma czas', 'zawsze kierownik', 'ten, kto odpisał ostatni']),
  c('mo-08', 'maile-oferty', 'r:mail-prowadzenie-watku', 'Co poprawiasz przy pierwszej odpowiedzi w wątku?', ['temat: rodzaj sprawy i numer zamówienia lub oferty', 'adres klienta', 'stopkę klienta', 'nic']),
  c('mo-09', 'maile-oferty', 'r:mail-podpis', 'Jak podpisujesz maile do klientów?', ['imieniem i nazwiskiem, ze stopką salonu', '„Zespół WallDecor”', 'samym imieniem', 'bez podpisu']),
  c('mo-10', 'maile-oferty', 'r:oferta-narzedzie', 'W czym przygotowujesz ofertę i jak ją wysyłasz?', ['w Subiekcie GT, jako PDF z krótkim opisem w treści maila', 'w arkuszu, jako link', 'w treści maila, bez dokumentu', 'w IdoSell']),
  c('mo-11', 'maile-oferty', 'r:oferta-przypomnienie', 'Ile przypomnień wysyłasz po ofercie bez odpowiedzi?', ['jedno', 'trzy', 'codziennie do skutku', 'żadnego']),
  c('mo-12', 'maile-oferty', 'r:mail-szablony', 'Jak korzystasz z szablonu odpowiedzi?', ['jako punktu wyjścia: dopasowujesz go do pytania klienta', 'wklejasz bez zmian', 'tylko gdy opiekun każe', 'nie korzystasz']),

  // ─── Zamówienia, płatności, zwroty ─────────────────────────────────────────
  n('zp-01', 'zamowienia-platnosci', 'platnosc-towar', 'Ile procent wartości towaru klient wpłaca przed zamówieniem u dostawcy?', 'value', '%'),
  n('zp-02', 'zamowienia-platnosci', 'kaucja-wzorniki', 'Ile wynosi kaucja za wypożyczenie wzorników?', 'value', 'zł'),
  n('zp-03', 'zamowienia-platnosci', 'kaucja-zwrot-termin', 'W ciągu ilu dni roboczych od oddania wzorników zwracamy kaucję?', 'value', 'dni robocze'),
  n('zp-04', 'zamowienia-platnosci', 'zwrot-odpowiedz', 'W ciągu ilu dni klient dostaje odpowiedź na żądanie zwrotu?', 'value', 'dni'),
  n('zp-05', 'zamowienia-platnosci', 'szkoda-dpd', 'W ciągu ilu godzin od dostawy spisuje się protokół szkody DPD?', 'value', 'godz.'),
  c('zp-06', 'zamowienia-platnosci', 'r:zamowienie-u-dostawcy', 'Kiedy zamawiasz towar u dostawcy?', ['po wpłacie klienta', 'od razu po wysłaniu oferty', 'po wpłacie 10%', 'gdy klient obieca przelew']),
  c('zp-07', 'zamowienia-platnosci', 'r:platnosc-towar', 'Kiedy rozliczamy montaż i szycie?', ['po wykonaniu', 'w całości z góry', 'po roku', 'nigdy osobno']),
  m('zp-08', 'zamowienia-platnosci', 'r:zwroty-wylaczenia', 'Co nie podlega zwrotowi?', ['fototapeta na wymiar', 'farba mieszana na kolor', 'tkanina cięta z metra'], ['nienaruszona tapeta w rolkach']),
  c('zp-09', 'zamowienia-platnosci', 'r:proforma-dostawcy', 'Co robisz z proformą od dostawcy?', ['sprawdzasz ją i przekazujesz Piotrowi z tematem: dostawca, kwota, klient, termin', 'płacisz sam', 'odkładasz do końca tygodnia', 'przesyłasz klientowi']),
  c('zp-10', 'zamowienia-platnosci', 'r:proforma-dostawcy', 'Kiedy wychodzi przelew za towar do dostawcy?', ['tego samego albo następnego dnia', 'w stały dzień tygodnia', 'raz w miesiącu', 'po dostawie towaru']),
  c('zp-11', 'zamowienia-platnosci', 'p:21:8', 'Paczka od producenta zaginęła w drodze do klienta. Kto wyjaśnia sprawę?', ['salon z przewoźnikiem i nadawcą; klienta prosisz tylko o zdjęcia i opis', 'klient przez formularz przewoźnika', 'nikt, czekamy', 'architekt']),
  c('zp-12', 'zamowienia-platnosci', 'r:idosell-status', 'Klient odpisuje na powiadomienie „Jesteśmy w trakcie kompletowania zamówienia”. Co mu podajesz?', ['konkretną datę albo dzień, w którym wrócisz z informacją', 'to samo powiadomienie jeszcze raz', 'nic, to automat', 'numer do dostawcy']),
  c('zp-13', 'zamowienia-platnosci', 'r:opoznienie-informuj', 'Dostawca przesuwa termin. Co robisz?', ['informujesz klienta, zanim sam zapyta, i podajesz nową datę', 'czekasz na pytanie klienta', 'nie mówisz nic', 'anulujesz zamówienie']),
  c('zp-14', 'zamowienia-platnosci', 'p:29:4', 'Czy z kaucji za wzorniki potrącamy inne należności?', ['nie; inne należności rozliczamy osobną fakturą', 'tak, koszt wysyłki', 'tak, 10% za obsługę', 'tak, koszt próbek']),
  c('zp-15', 'zamowienia-platnosci', 'p:21:3', 'Klient zgłasza, że w dostawie brakuje dwóch listew. Od czego zaczynasz?', ['przyjmujesz zgłoszenie i od razu przekazujesz je dostawcy', 'prosisz o ponowne przeliczenie', 'odsyłasz do przewoźnika', 'czekasz tydzień']),

  // ─── Dostawcy ──────────────────────────────────────────────────────────────
  n('ds-01', 'dostawcy', 'dostawca-orac-decor-leadtime', 'Orac Decor: ile dni roboczych najdłużej czekamy na dostawę?', 'valueTo', 'dni robocze'),
  n('ds-02', 'dostawcy', 'dostawca-sandberg-leadtime', 'Sandberg: jaki najdłuższy termin dostawy (w dniach) podajesz klientowi?', 'valueTo', 'dni'),
  n('ds-03', 'dostawcy', 'dostawca-wallcraft-leadtime', 'WallCraft: ile dni roboczych najdłużej trwa realizacja od zaksięgowania wpłaty?', 'valueTo', 'dni robocze'),
  n('ds-04', 'dostawcy', 'dostawca-wall-and-deco-leadtime', 'Wall&Deco: ile tygodni najdłużej trwa realizacja?', 'valueTo', 'tygodnie'),
  n('ds-05', 'dostawcy', 'dostawca-benjamin-moore-leadtime', 'Benjamin Moore: ile dni roboczych najkrócej trwa dostawa?', 'value', 'dni robocze'),
  c('ds-06', 'dostawcy', 'r:terminy-z-tabeli', 'Skąd bierzesz termin realizacji dla klienta?', ['z danych dostawcy w aplikacji', 'z pamięci', 'z poprzedniego maila', 'podajesz zawsze tydzień']),
  c('ds-07', 'dostawcy', 'r:terminy-z-tabeli', 'Dla dostawcy nie ma wpisanego terminu. Co robisz?', ['potwierdzasz termin u dostawcy i dopisujesz go', 'podajesz termin innego dostawcy', 'mówisz klientowi, że nie wiadomo', 'zgadujesz']),
  c('ds-08', 'dostawcy', 'r:dostawcy-uzupelnianie', 'Kto uzupełnia i aktualizuje dane dostawców?', ['nowa osoba, począwszy od wdrożenia', 'tylko Piotr', 'dostawcy', 'nikt']),
  c('ds-09', 'dostawcy', 'p:5:1', 'Klient pyta o dostępność produktu. Gdzie ją sprawdzasz?', ['u dostawcy: w B2B, mailem albo telefonicznie', 'w pamięci', 'w starej ofercie', 'u innego klienta']),
  c('ds-10', 'dostawcy', 'p:5:3', 'Czekasz jeszcze na odpowiedź dostawcy o dostępności. Kiedy odpisujesz klientowi?', ['tego samego dnia, nawet bez ostatecznej odpowiedzi', 'gdy dostawca odpowie', 'po tygodniu', 'wcale']),
  c('ds-11', 'dostawcy', 'p:5:2', 'Klient dokupuje tapetę do wcześniejszego zamówienia. O co pytasz dostawcę?', ['o partię produkcyjną', 'o kolor kartonu', 'o cenę katalogową sprzed roku', 'o nic']),

  // ─── Montaż i usługi z wykonaniem ──────────────────────────────────────────
  n('mu-01', 'montaz-uslugi', 'montaz-minimum-zlecenia', 'Ile wynosi minimalna wartość zlecenia montażu (netto)?', 'value', 'zł netto'),
  n('mu-02', 'montaz-uslugi', 'montaz-kilometrowka', 'Wykonawca ma do przejechania 60 km poza Warszawą. Ile wynosi kilometrówka netto?', '60 * value', 'zł netto'),
  n('mu-03', 'montaz-uslugi', 'montaz-pusty-podjazd', 'Ile kosztuje pusty podjazd (netto)?', 'value', 'zł netto'),
  n('mu-04', 'montaz-uslugi', 'montaz-cena-obiektowe', 'Montaż tapety obiektowej na 30 m². Ile wynosi robocizna netto?', '30 * value', 'zł netto'),
  n('mu-05', 'montaz-uslugi', 'montaz-cena-specjalistyczne', 'Montaż tapety specjalistycznej na 20 m². Ile wynosi robocizna netto?', '20 * value', 'zł netto'),
  n('mu-06', 'montaz-uslugi', 'montaz-cena-szerokie', 'Montaż tapety szerokiej na 25 m². Ile wynosi robocizna netto?', '25 * value', 'zł netto'),
  n('mu-07', 'montaz-uslugi', 'montaz-usuniecie-tapety', 'Usunięcie starej tapety z 20 m². Ile to kosztuje netto?', '20 * value', 'zł netto'),
  n('mu-08', 'montaz-uslugi', 'montaz-gruntowanie', 'Gruntowanie 30 m² ściany. Ile to kosztuje netto?', '30 * value', 'zł netto'),
  n('mu-09', 'montaz-uslugi', 'montaz-gruntowanie-minimum', 'Gruntowanie małej ściany wychodzi z metrażu na 120 zł netto. Ile policzysz?', 'max(120, value)', 'zł netto'),
  n('mu-10', 'montaz-uslugi', 'montaz-drzwi-wywiniecie', 'Klient chce okleić troje drzwi z wywinięciem. Ile to kosztuje?', '3 * value', 'zł'),
  n('mu-11', 'montaz-uslugi', 'montaz-drzwi-plasko', 'Dwoje drzwi oklejanych na płasko. Ile to kosztuje?', '2 * value', 'zł'),
  n('mu-12', 'montaz-uslugi', 'montaz-zaliczka', 'Projekt z montażem ma wartość 16 000 zł netto. Ile wynosi zaliczka?', '16000 * value / 100', 'zł netto'),
  n('mu-13', 'montaz-uslugi', 'montaz-zaliczka-prog', 'Powyżej jakiej wartości projektu (netto) pobieramy zaliczkę na montaż?', 'value', 'zł netto'),
  n('mu-14', 'montaz-uslugi', 'montaz-odwolanie', 'Ile kosztuje odwołanie montażu na mniej niż 24 godziny przed terminem?', 'value', 'zł'),
  n('mu-15', 'montaz-uslugi', 'montaz-gwarancja', 'Ile miesięcy gwarancji dajemy na usługę montażu?', 'value', 'miesiące'),
  n('mu-16', 'montaz-uslugi', 'vat-usluga-prywatny', 'Montaż tapety z materiałem dla osoby prywatnej: 5000 zł netto. Ile to brutto?', '5000 * (1 + value / 100)', 'zł brutto'),
  n('mu-17', 'montaz-uslugi', 'vat-firma-towar', 'Ta sama usługa dla firmy: 5000 zł netto. Ile to brutto?', '5000 * (1 + value / 100)', 'zł brutto'),
  n('mu-18', 'montaz-uslugi', 'montaz-kolejka', 'Ile tygodni najdłużej trwa kolejka do montażu, o której uprzedzasz przy wycenie?', 'valueTo', 'tygodnie'),
  c('mu-19', 'montaz-uslugi', 'p:16:1', 'Klient kupił tapetę gdzie indziej i prosi o montaż. Co odpowiadasz?', ['montujemy tylko towar kupiony w WallDecor', 'umawiasz montaż za dopłatą', 'podajesz telefon do wykonawcy', 'umawiasz montaż po obejrzeniu tapety']),
  c('mu-20', 'montaz-uslugi', 'r:montaz-zakres', 'Klient prosi o numer telefonu do montażysty. Co robisz?', ['nie przekazujesz danych wykonawców; montaż umawiasz przez WallDecor', 'podajesz numer', 'wysyłasz wizytówkę', 'odsyłasz do internetu']),
  c('mu-21', 'montaz-uslugi', 'r:montaz-dojazd-warszawa', 'Ile kosztuje dojazd wykonawcy na montaż w Warszawie?', ['nic, jest w cenie', '500 zł netto', '250 zł netto', '2 zł za kilometr']),
  c('mu-22', 'montaz-uslugi', 'r:montaz-faktura-koncowa', 'Kiedy wystawiasz fakturę końcową za montaż?', ['po zakończeniu prac i protokole odbioru', 'przed montażem', 'w dniu wyceny', 'po wpłacie za materiał']),
  c('mu-23', 'montaz-uslugi', 'r:vat-usluga-prywatny', 'O co pytasz przed wyceną montażu ze względu na VAT?', ['czy klient kupuje prywatnie, czy na firmę', 'o kolor ścian', 'o wiek budynku', 'o nic']),
  c('mu-24', 'montaz-uslugi', 'p:16:5', 'Jak nazywasz wycenę montażu przed pomiarem?', ['wstępną', 'ostateczną', 'gwarantowaną', 'ryczałtową']),
  c('mu-25', 'montaz-uslugi', 'p:16:7', 'Kiedy wyceniasz prace dodatkowe przy montażu?', ['przed montażem', 'dopiero na fakturze', 'po reklamacji', 'nie wyceniasz']),
  c('mu-26', 'montaz-uslugi', 'r:vat-tkaniny', 'Dlaczego przy dekoracjach okiennych wystawiasz dwa dokumenty?', ['bo tkaniny i szycie mają 23%, a karnisze z montażem 8% dla klienta prywatnego', 'bo tak chce szwalnia', 'bo są dwie raty', 'nie wystawiasz dwóch']),
  c('mu-27', 'montaz-uslugi', 'r:niestandardowe', 'Realizacja niestandardowa (tapicer, panele na zamówienie): jaka wpłata i czy jest zwrot?', ['wpłata 100%, bez możliwości zwrotu', 'zaliczka 10%, zwrot w 14 dni', 'płatność po wykonaniu', 'wpłata 50%, zwrot po odliczeniu kosztów']),

  // ─── Reklamacje i trudne sytuacje ──────────────────────────────────────────
  n('rk-01', 'reklamacje', 'reklamacja-eskalacja', 'Po ilu dniach bez rozwiązania reklamacja idzie do Piotra?', 'value', 'dni'),
  n('rk-02', 'reklamacje', 'reklamacja-sztukateria-termin', 'W ile dni najdłużej zamykamy reklamację sztukaterii?', 'valueTo', 'dni'),
  n('rk-03', 'reklamacje', 'reklamacja-tapeta-odpowiedz', 'W ile dni oczekujemy pierwszej odpowiedzi producenta w reklamacji tapety?', 'value', 'dni'),
  n('rk-04', 'reklamacje', 'reklamacja-tapeta-zamkniecie', 'W ile tygodni najdłużej zamykamy reklamację tapety?', 'value', 'tygodnie'),
  c('rk-05', 'reklamacje', 'r:reklamacje-skrzynka', 'Z której skrzynki prowadzimy reklamacje obu salonów?', ['z info@', 'z pulawska@', 'z prywatnej', 'z tej, na którą przyszło zgłoszenie']),
  c('rk-06', 'reklamacje', 'p:15:1', 'Reklamacja przyszła na pulawska@. Co robisz?', ['przenosisz ją na info@ i dajesz znać klientowi', 'prowadzisz ją z pulawska@', 'prosisz klienta o ponowne wysłanie', 'przekazujesz Piotrowi']),
  c('rk-07', 'reklamacje', 'p:15:3', 'Co możesz obiecać klientowi w reklamacji?', ['tylko to, co producent potwierdził: liczbę sztuk, termin, cenę', 'wymianę całego towaru', 'zwrot pieniędzy', 'rabat 10% na przeprosiny']),
  c('rk-08', 'reklamacje', 'p:15:4', 'O co prosisz klienta w sprawie reszty towaru?', ['żeby jej nie montował i nie zamawiał towaru na nowo na własną rękę', 'żeby zamontował resztę', 'żeby ją wyrzucił', 'żeby odesłał ją na własny koszt']),
  c('rk-09', 'reklamacje', 'r:rekompensata', 'Klient po reklamacji chce rabatu. Kto decyduje?', ['kierownik salonu albo Piotr; Ty przedstawiasz, co dał dostawca', 'Ty, do 10%', 'dostawca', 'klient']),
  c('rk-10', 'reklamacje', 'p:15:10', 'Kiedy wpisujesz sprawę do rejestru reklamacji?', ['w dniu zgłoszenia, z aktualizacją po każdym kroku', 'po zamknięciu sprawy', 'raz w miesiącu', 'gdy Piotr poprosi']),
  c('rk-11', 'reklamacje', 'r:przekazanie-sprawy', 'Klient grozi sądem i mediami. Co robisz?', ['przekazujesz sprawę Piotrowi od razu; niczego nie komentujesz i nie obiecujesz', 'obiecujesz zwrot pieniędzy', 'tłumaczysz, że nie ma racji', 'kończysz rozmowę bez słowa']),
  c('rk-12', 'reklamacje', 'r:przekazanie-sprawy', 'Klient jest agresywny i grozi pracownikom. Co jest najważniejsze?', ['bezpieczeństwo: kierownik lub Piotr, przy zagrożeniu 112', 'dokończenie sprzedaży', 'udowodnienie racji', 'rabat']),
  c('rk-13', 'reklamacje', 'r:wlasny-blad', 'Zauważasz własny błąd w ofercie. Co robisz?', ['zgłaszasz go od razu przełożonemu, przepraszasz klienta i wyjaśniasz przed zamówieniem', 'czekasz, czy klient zauważy', 'poprawiasz po cichu na fakturze', 'obiecujesz rekompensatę']),
  c('rk-14', 'reklamacje', 'r:trudna-rozmowa', 'Mówisz: „Widzę, że jest Pani bardzo zdenerwowana, i rozumiem dlaczego”. Czy to przyznanie się do winy?', ['nie, to nazwanie emocji klienta', 'tak', 'tak, dlatego tego nie mówimy', 'zależy od tonu']),
  c('rk-15', 'reklamacje', 'p:15:9', 'Klient ma przez reklamację wstrzymany remont. Co robisz?', ['pytasz Piotra o natychmiastowe domówienie towaru', 'czekasz na producenta', 'obiecujesz rekompensatę', 'każesz kupić towar gdzie indziej']),
  c('rk-16', 'reklamacje', 'p:15:2', 'Kiedy odpisujesz na zgłoszenie reklamacyjne?', ['tego samego dnia, z prośbą o komplet danych', 'po odpowiedzi producenta', 'w ciągu tygodnia', 'gdy klient napisze drugi raz']),
  m('rk-17', 'reklamacje', 'r:reklamacja-szesc-krokow', 'O które zdjęcia prosisz klienta w reklamacji?', ['wada z bliska', 'karton z każdej strony', 'etykieta z numerem partii'], ['zdjęcie dowodu osobistego']),

  // ─── Architekci i biura projektowe ─────────────────────────────────────────
  n('ar-01', 'architekci', 'program-partnerski', 'Zamówienia klientów architekta: 12 000 zł netto po zwrotach, opłacone i dostarczone. Ile wynosi prowizja?', '12000 * value / 100', 'zł'),
  n('ar-02', 'architekci', 'architekt-probki', 'W ciągu ilu godzin program partnerski obiecuje próbki dla biur?', 'value', 'godz.'),
  n('ar-03', 'architekci', 'architekt-wstrzymanie', 'Na ile dni przed wysyłką prosisz architekta o sygnał przy wstrzymanym towarze?', 'value', 'dni'),
  n('ar-04', 'architekci', 'architekt-do-piotra', 'Po ilu dniach opóźnienia wypłaty prowizji sprawa idzie do Piotra?', 'value', 'dni'),
  c('ar-05', 'architekci', 'r:program-partnerski', 'Biuro prosi o 10% rabatu i prowizję jednocześnie. Co odpowiadasz?', ['prowizja albo rabat, nigdy jedno i drugie', 'zgadzasz się', 'dajesz po 5%', 'dajesz rabat teraz, prowizję później']),
  c('ar-06', 'architekci', 'p:28:1', 'Jaką cenę dostaje architekt w wycenie?', ['ceny dla klienta; osobnej ceny dla architekta nie ma', 'hurtową', 'niższą o 20%', 'netto bez marży']),
  c('ar-07', 'architekci', 'p:28:3', 'Gdzie wpisujesz nazwisko architekta przy zamówieniu jego klienta?', ['w uwagach zamówienia w Subiekcie GT', 'w temacie maila', 'nigdzie', 'w IdoSell, w polu rabat']),
  c('ar-08', 'architekci', 'r:prowizja-liczenie', 'Od czego i kiedy liczysz prowizję?', ['od kwoty netto, po zwrotach, gdy towar jest opłacony i dostarczony', 'od kwoty brutto w dniu oferty', 'od wartości oferty', 'od zaliczki']),
  c('ar-09', 'architekci', 'p:28:6', 'Klient architekta prosi o rabat, który zmniejszy prowizję. Kiedy go dajesz?', ['tylko po pisemnym potwierdzeniu architekta', 'po rozmowie telefonicznej z architektem', 'od razu', 'nigdy']),
  c('ar-10', 'architekci', 'p:12:5', 'Nowe biuro pyta o współpracę. Co wysyłasz?', ['firmowy mail „Warunki współpracy” z aktualnym programem partnerskim', 'własną propozycję prowizji', 'nic, przekazujesz Piotrowi', 'cennik hurtowy']),
  c('ar-11', 'architekci', 'r:klient-z-projektem', 'Klient przychodzi z projektem architekta, a Ty widzisz lepsze rozwiązanie. Co robisz?', ['uzgadniasz zmianę najpierw z architektem', 'proponujesz ją klientowi od razu', 'krytykujesz projekt', 'ignorujesz projekt']),
  c('ar-12', 'architekci', 'p:28:8', 'Kto robi przelew prowizji i co robisz po przekazaniu faktury?', ['przelew robi Piotr; po tygodniu sprawdzasz, czy wyszedł', 'robisz przelew samodzielnie', 'przelew robi klient', 'nic nie sprawdzasz']),
  c('ar-13', 'architekci', 'r:architekt-do-piotra', 'Klient prowadzony przez architekta składa skargę. Co robisz?', ['przekazujesz Piotrowi tego samego dnia', 'załatwiasz sam w ciągu tygodnia', 'przekazujesz architektowi', 'czekasz na rozwój sytuacji']),
  c('ar-14', 'architekci', 'r:architekt-do-piotra', 'Biuro prosi o rabat 15%. Co robisz?', ['przekazujesz Piotrowi, bo to rabat inny niż 10%', 'zgadzasz się', 'dajesz 12%', 'odmawiasz bez pytania']),
  c('ar-15', 'architekci', 'p:28:7', 'Co wysyłasz architektowi na koniec miesiąca?', ['tabelę: zamówienie, faktura, netto, zapłacone, prowizja', 'fakturę za prowizję', 'nic', 'cennik']),
]
