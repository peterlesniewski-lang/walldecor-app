// Quizzes and the 6-week training plan, imported once (stan na 08.12.2026).
// Weeks 1–2 follow the product programme day by day. The sources describe weeks 3–6 only
// week by week, so their split into days is a proposal to be adjusted in practice.
import { TOPICS, type TopicKey } from '@/lib/knowledge/topics'
import type { StepKind } from '@/lib/training/plan'

export interface SeedQuiz {
  key: string
  title: string
  description: string
  kind: 'product' | 'service' | 'final'
  topics: TopicKey[]
  questionCount: number
  passPercent: number
  order: number
}

const SERVICE_TOPICS = TOPICS.filter((topic) => topic.group === 'service').map((topic) => topic.key)
const ALL_TOPICS = TOPICS.map((topic) => topic.key)

const quiz = (key: string, order: number, kind: SeedQuiz['kind'], title: string, topics: TopicKey[], questionCount: number, description: string, passPercent = 80): SeedQuiz => ({
  key, order, kind, title, topics, questionCount, description, passPercent,
})

export const SEED_QUIZZES: SeedQuiz[] = [
  quiz('Q1', 1, 'product', 'Q1. Sztukateria', ['sztukateria'], 15, 'Materiały, dobór gzymsu, akcesoria, wyliczenie metrów z zapasem.'),
  quiz('Q2', 2, 'product', 'Q2. Farby dekoracyjne', ['farby-dekoracyjne'], 15, 'Efekty, podłoże, grunt i zabezpieczenie.'),
  quiz('Q3', 3, 'product', 'Q3. Tynki i mikrocement', ['tynki'], 15, 'Rodzaje tynków, strefa mokra, wycena z wykonaniem.'),
  quiz('Q4', 4, 'product', 'Q4. Farby ścienne', ['farby-scienne'], 15, 'Dobór farby, klasy odporności, wyliczenie litrów.'),
  quiz('Q5', 5, 'product', 'Q5. Tapety i fototapety', ['tapety'], 20, 'Rodzaje tapet, wyliczenie rolek z raportem, fototapeta na wymiar.'),
  quiz('Q6', 6, 'product', 'Q6. Tkaniny', ['tkaniny'], 15, 'Parametry tkanin, zasłony, wyliczenie metrażu.'),
  quiz('Q7', 7, 'product', 'Q7. Scenariusze łączone', ['scenariusze'], 5, 'Propozycja na całe pomieszczenie i kolejność prac.'),
  quiz('S3', 8, 'service', 'Sprawdzian 1. Cena, rabaty, maile i oferty', ['cena-rabaty', 'maile-oferty', 'zasady-ogolne'], 10, 'Zasady z tygodnia 3.'),
  quiz('S4', 9, 'service', 'Sprawdzian 2. Zamówienia, dostawcy, reklamacje, telefon', ['zamowienia-platnosci', 'dostawcy', 'reklamacje', 'salon-telefon'], 10, 'Zasady z tygodnia 4.'),
  quiz('S5', 10, 'service', 'Sprawdzian 3. Architekci i montaż', ['architekci', 'montaz-uslugi'], 10, 'Zasady z tygodnia 5.'),
  quiz('S6', 11, 'service', 'Sprawdzian 4. Wszystkie zasady obsługi', SERVICE_TOPICS, 10, 'Powtórka zasad obsługi przed quizem końcowym.'),
  quiz('FINAL', 12, 'final', 'Quiz końcowy', ALL_TOPICS, 40, '40 pytań ze wszystkich tematów, w tym scenariusze.', 85),
]

export interface SeedStep {
  key: string
  week: number
  day: number
  order: number
  kind: StepKind
  title: string
  description?: string
  links?: { label: string; href: string }[]
  quizKey?: string
  gateQuizKeys?: string[]
}

export const TRAINING_PLAN = {
  key: 'obsluga-klienta',
  name: 'Wdrożenie: obsługa klienta',
  description: '6 tygodni (30 dni roboczych): dwa tygodnie produktów, cztery tygodnie obsługi. Dni 31–40 to rezerwa na powtórki.',
}

const rules = (topic: TopicKey, label = 'Zasady') => ({ label, href: `/knowledge/rules?topic=${topic}` })
const cases = { label: 'Typy spraw i szablony', href: '/knowledge?category=customer-service' }
const library = { label: 'Biblioteka wzorników', href: '/biblioteka' }
const suppliers = { label: 'Dostawcy', href: '/knowledge/suppliers' }

type StepDraft = Omit<SeedStep, 'key' | 'week' | 'day' | 'order' | 'gateQuizKeys'> & { id: string }

const learn = (id: string, title: string, description?: string, links?: SeedStep['links']): StepDraft => ({ id, kind: 'learn', title, description, links })
const practice = (id: string, title: string, description?: string, links?: SeedStep['links']): StepDraft => ({ id, kind: 'practice', title, description, links })
const task = (id: string, title: string, description?: string, links?: SeedStep['links']): StepDraft => ({ id, kind: 'task', title, description, links })
const assess = (id: string, title: string, description?: string): StepDraft => ({ id, kind: 'assessment', title, description })
const meeting = (id: string, title: string, description?: string): StepDraft => ({ id, kind: 'meeting', title, description })
const quizStep = (quizKey: string, title: string): StepDraft => ({ id: `quiz-${quizKey.toLowerCase()}`, kind: 'quiz', title, quizKey, description: 'Dwa podejścia dziennie.' })

function day(dayNo: number, gates: string[], drafts: StepDraft[]): SeedStep[] {
  return drafts.map(({ id, ...draft }, index) => ({
    ...draft,
    key: `d${String(dayNo).padStart(2, '0')}-${id}`,
    week: Math.ceil(dayNo / 5),
    day: dayNo,
    order: index + 1,
    gateQuizKeys: gates,
  }))
}

/** The rhythm of a product day in weeks 1–2. */
function productDay(dayNo: number, gates: string[], input: { topic: TopicKey; name: string; theory: string; scene: string; quizKey: string; extraLinks?: SeedStep['links']; extra?: StepDraft[] }) {
  return day(dayNo, gates, [
    learn('teoria', `Teoria: ${input.name}`, input.theory, [rules(input.topic, `Zasady: ${input.name}`), ...(input.extraLinks ?? [])]),
    practice('salon', 'Salon z opiekunem: wzorniki, próbki, karty techniczne', 'Dwie–trzy godziny przy produktach z dzisiejszej kategorii.'),
    task('obserwacja', 'Obserwacja doradcy przy klientach', 'Godzina przy klientach pytających o dzisiejszą kategorię.'),
    practice('scenka', 'Scenka z opiekunem', input.scene),
    ...(input.extra ?? []),
    quizStep(input.quizKey, `Quiz ${input.quizKey}`),
  ])
}

const WEEK1 = ['Q1', 'Q2', 'Q3', 'Q4', 'Q5']

export const SEED_STEPS: SeedStep[] = [
  // ─── Tydzień 1: produkty ───────────────────────────────────────────────────
  ...day(1, [], [
    task('start', 'Poznaj salon, ekspozycję i narzędzia', 'Oba salony, ekspozycja, wzorniki. Dostępy: Subiekt GT, podgląd IdoSell, skrzynki info@ i pulawska@, platformy B2B dostawców.'),
    learn('zasady', 'Pięć zasad obsługi i powitanie klienta', undefined, [rules('zasady-ogolne', 'Zasady firmy i rola'), rules('salon-telefon', 'Klient w salonie')]),
  ]),
  ...productDay(1, [], {
    topic: 'sztukateria', name: 'sztukateria', quizKey: 'Q1', extraLinks: [library],
    theory: 'Materiały, rodzaje elementów, dobór gzymsu do wysokości sufitu, trzy kleje, wyliczenie metrów z zapasem. Marki: Orac Decor, Mardom Decor, NMC, Creativa, Lamelli.',
    scene: 'Klientka remontuje salon w kamienicy (3,4 m) i chce „coś klasycznego, ale nie przesadzonego”. Pyta o listwę z ukrytym LED nad oknem.',
  }).map((step) => ({ ...step, order: step.order + 2 })),
  ...productDay(2, ['Q1'], {
    topic: 'farby-dekoracyjne', name: 'farby dekoracyjne', quizKey: 'Q2',
    theory: 'Efekty Novacolor (Africa, Dune, Animamundi, Ruston, Ironic, Verderame), wymagania podłoża, grunt i zabezpieczenie.',
    scene: 'Klient chce „ścianę jak z betonu” w salonie, ale sam nie maluje i nie ma wykonawcy.',
  }),
  ...productDay(3, ['Q2'], {
    topic: 'tynki', name: 'tynki dekoracyjne i mikrocement', quizKey: 'Q3',
    theory: 'Rodzaje tynków, co nadaje się do strefy mokrej, system mikrocementu, wycena z wykonaniem.',
    scene: 'Klientka chce łazienkę „bez fug”, ściany i podłoga w jednym materiale. Słyszała o mikrocemencie i tadelakcie.',
  }),
  ...productDay(4, ['Q3'], {
    topic: 'farby-scienne', name: 'farby ścienne', quizKey: 'Q4',
    theory: 'Linie Benjamin Moore, klasy odporności na szorowanie, połysk, wyliczenie litrów na dwie warstwy, mieszalnik na Puławskiej.',
    scene: 'Młoda rodzina maluje korytarz i pokój dziecka: z ciemnozielonego na jasnobeżowy, „żeby dało się zmyć kredki”.',
  }),
  ...productDay(5, ['Q4'], {
    topic: 'tapety', name: 'tapety i fototapety', quizKey: 'Q5', extraLinks: [library],
    theory: 'Rodzaje tapet, symbole na etykiecie, wyliczenie rolek z raportem, kadr fototapety, wersje Wall&Deco. Kolekcji nie uczysz się z listy: wzorniki z salonu są w Bibliotece wzorników.',
    scene: 'Tapeta z dużym wzorem roślinnym na ścianę za łóżkiem (4,2 × 2,8 m) i fototapeta z lasem do pokoju syna.',
    extra: [
      task('biblioteka', 'Biblioteka wzorników: sprawdź kolekcje ze statusem „do sprawdzenia” dla Puławskiej i zgłoś braki', 'Zadanie wdrożeniowe na cały tydzień 1: zacznij w dniu 1 przy sztukaterii, zamknij do końca tygodnia. Spis prowadzimy tylko w Bibliotece wzorników.', [library]),
    ],
  }),

  // ─── Tydzień 2: tkaniny, łączenie produktów, symulacja ─────────────────────
  ...productDay(6, WEEK1, {
    topic: 'tkaniny', name: 'tkaniny', quizKey: 'Q6',
    theory: 'Parametry tkanin obiciowych, rodzaje zasłon, wyliczenie metrażu. Marki: Casamance, Camengo.',
    scene: 'Klientka z dwojgiem małych dzieci i kotem chce odnowić sofę i uszyć zasłony do sypialni, bo „słońce budzi o 5 rano”.',
  }),
  ...day(7, ['Q6'], [
    learn('laczenie', 'Łączenie produktów w jedną propozycję', 'Kolejność prac, spójność stylu, kompletność, jedna oferta w wersji podstawowej i rozszerzonej.', [rules('scenariusze', 'Zasady: scenariusze łączone')]),
    practice('scenariusz-a', 'Scenariusz A: salon w kamienicy', 'Lista produktów, uzasadnienie, kolejność prac i szkic oferty. Opiekun ocenia: produkty, wyliczenia, akcesoria, kolejność, spójność.'),
    practice('scenariusz-b', 'Scenariusz B: sypialnia z efektem hotelowym', 'Tak samo: lista produktów, uzasadnienie, kolejność prac i szkic oferty.'),
    task('klienci', 'Obsługa klientów razem z opiekunem', 'Liczysz rolki, listwy, farbę i tkaniny na prawdziwych zapytaniach.'),
  ]),
  ...day(8, ['Q6'], [
    practice('scenariusz-c', 'Scenariusz C: łazienka bez płytek'),
    practice('scenariusz-d', 'Scenariusz D: projekt architektki dla restauracji'),
    practice('scenariusz-e', 'Scenariusz E: pokój dziecka'),
    quizStep('Q7', 'Quiz Q7'),
  ]),
  ...day(9, ['Q7'], [
    learn('powtorka', 'Powtórka kategorii z najsłabszymi wynikami', 'Wróć do zasad z tematów, w których quiz poszedł najsłabiej.', [{ label: 'Wszystkie zasady', href: '/knowledge/rules' }]),
    practice('roznice', 'Ćwiczenie „kiedy X, a kiedy Y” z opiekunem', 'Szybkie pytania o różnice między produktami.'),
    task('wyliczenia', 'Powtórka wyliczeń: rolki, litry, metry listew, metraż zasłon', undefined, [rules('tapety', 'Wyliczanie rolek')]),
  ]),
  ...day(10, ['Q7'], [
    assess('symulacja', 'Symulacja rozmowy z klientem (30 minut)', 'Scenariusz łączący co najmniej trzy kategorie. Zaliczenie: 7 z 8 punktów, w tym obowiązkowo wyliczenia i sprawdzanie parametrów. Formularz wypełnia opiekun.'),
    meeting('rozmowa-2tyg', 'Rozmowa z opiekunem po dwóch tygodniach', 'Co poszło dobrze, co powtórzyć przed częścią o obsłudze.'),
  ]),

  // ─── Tydzień 3: cena, oferty, maile ────────────────────────────────────────
  ...day(11, [], [
    learn('cena', 'Rozmowa o cenie i rabaty', 'Pierwsza oferta bez rabatu, limit i próg, „w internecie taniej”, promocje.', [rules('cena-rabaty', 'Zasady: cena i rabaty'), cases]),
    learn('skrzynka', 'Zasady wspólnej skrzynki i podpis', undefined, [rules('maile-oferty', 'Zasady: maile i oferty')]),
    task('watki', 'Przeczytaj wątki w info@ i pulawska@ i rozpoznaj typy spraw', 'Do każdego wątku dopasuj typ sprawy z listy 30 typów.', [cases]),
  ]),
  ...day(12, [], [
    learn('oferta', 'Oferta w Subiekcie GT', 'Brutto i netto, ważność 30 dni, „wersja 2”, opis w treści maila. Typy spraw: oferta po wizycie, zapytanie o wycenę mailem.', [cases]),
    practice('oferta-cwiczenie', 'Przygotuj ofertę ćwiczebną z opiekunem'),
    task('wyceny', 'Odpowiedz na zapytania o wycenę', 'Opiekun sprawdza przed wysłaniem.'),
  ]),
  ...day(13, [], [
    learn('dostepnosc', 'Dostępność, status zamówienia i termin', 'Termin zawsze z danych dostawcy. Typy spraw: pytanie o dostępność i termin, status zamówienia.', [suppliers, cases]),
    learn('probki', 'Próbki', 'Próbka Benjamin Moore, próbki tapet i fototapet, telefon po 5–7 dniach.', [rules('zamowienia-platnosci', 'Zasady: zamówienia i płatności')]),
    task('odpowiedzi', 'Odpowiedz na pytania o dostępność i status', 'Opiekun sprawdza przed wysłaniem.'),
  ]),
  ...day(14, [], [
    learn('domykanie', 'Domykanie i przypomnienia', 'Podsumowanie spotkania, oferta bez odpowiedzi, przypomnienie o płatności.', [cases]),
    practice('drogo', 'Scenka: klient mówi „drogo”', undefined, [rules('cena-rabaty', 'Gdy klient mówi „drogo”')]),
    task('kalendarz', 'Ustaw przypomnienia w kalendarzu dla wysłanych ofert', '7 dni po ofercie, 5–7 dni po próbce.'),
  ]),
  ...day(15, [], [
    learn('proforma', 'Proforma: lista kontrolna przed wysłaniem', 'Dane klienta, ilości, ceny, stawka VAT, wymiary.', [rules('maile-oferty', 'Zasady: maile i oferty')]),
    task('proforma-zadanie', 'Wystaw proformę z opiekunem'),
    quizStep('S3', 'Sprawdzian 1: cena, rabaty, maile i oferty'),
    assess('ocena-t3', 'Ocena odpowiedzi i ofert z tygodnia 3', 'Opiekun wpisuje oceny w karcie szkolenia. Do końca tygodnia 5: 10 odpowiedzi na maile i 3 oferty.'),
  ]),

  // ─── Tydzień 4: zamówienia, dostawcy, reklamacje, telefon ──────────────────
  ...day(16, [], [
    learn('zamowienie', 'Zamówienie u dostawcy po wpłacie klienta', 'Zamówienie mailem lub w B2B, proforma dostawcy do opłacenia, potwierdzenie terminu.', [rules('zamowienia-platnosci', 'Zasady: zamówienia i płatności'), cases]),
    task('zamowienie-zadanie', 'Złóż zamówienie u dostawcy z opiekunem'),
    task('dostawcy-1', 'Uzupełnij dane dostawców w aplikacji', 'Zacznij od dostawców bez danych: NMC, Lamelli, Inkiostro Bianco, TapLab, Coordonne, WallQuest, Wallfix, JAB.', [suppliers]),
  ]),
  ...day(17, [], [
    learn('reklamacja', 'Reklamacja: sześć kroków', 'Wada produktu, uszkodzenie w transporcie, co mówimy klientowi, rejestr.', [rules('reklamacje', 'Zasady: reklamacje'), cases]),
    task('reklamacja-zadanie', 'Poprowadź pierwszą reklamację z opiekunem i wpisz ją do rejestru'),
  ]),
  ...day(18, [], [
    learn('trudna', 'Trudna rozmowa i przekazanie sprawy', undefined, [rules('reklamacje', 'Zasady: reklamacje')]),
    practice('trudny-klient', 'Scenki z trudnym klientem'),
    learn('zwroty', 'Zwroty, wymiany i zamienniki', 'Zwrot albo wymiana towaru, zwrot pieniędzy klientowi, zmiana wzoru po zamówieniu, produkt wycofany.', [cases]),
  ]),
  ...day(19, [], [
    learn('telefon', 'Telefon i zgłoszenia z formularza', 'Telefon w ciągu godziny, cztery próby kontaktu, konsultacja.', [rules('salon-telefon', 'Zasady: salon i telefon'), cases]),
    practice('telefon-scenka', 'Scenka: telefon do osoby z formularza'),
    task('idosell', 'Obejrzyj zamówienia w IdoSell', 'Masz podgląd; zmiany robi doradca na Twoją prośbę.'),
    task('dostawcy-2', 'Uzupełnij kolejnych dostawców', undefined, [suppliers]),
  ]),
  ...day(20, [], [
    learn('fototapeta', 'Fototapeta na wymiar i przesyłki prosto do klienta', 'Kadr do akceptacji, zmiana wzoru muralu, numery przesyłek, protokół szkody.', [cases]),
    quizStep('S4', 'Sprawdzian 2: zamówienia, dostawcy, reklamacje, telefon'),
    assess('ocena-t4', 'Ocena odpowiedzi i ofert z tygodnia 4', 'Opiekun wpisuje oceny w karcie szkolenia.'),
  ]),

  // ─── Tydzień 5: architekci, montaż, usługi ─────────────────────────────────
  ...day(21, [], [
    learn('architekci', 'Architekci: wycena, zamówienie klienta, prowizja', undefined, [rules('architekci', 'Zasady: architekci'), cases]),
    task('architekci-zadanie', 'Oznacz zamówienia klientów architekta w Subiekcie GT', 'Nazwisko architekta w uwagach zamówienia.'),
    task('samodzielnie', 'Typowe maile wysyłasz bez sprawdzania', 'Wyceny, dostępność, status. Nietypowe sprawy nadal pokazujesz opiekunowi.'),
  ]),
  ...day(22, [], [
    learn('montaz', 'Montaż: cennik, wycena i umawianie terminu', undefined, [rules('montaz-uslugi', 'Zasady: montaż i usługi'), cases]),
    practice('montaz-wyceny', 'Wyceń montaż dla trzech zapytań', 'Dwie kwoty: sam materiał oraz materiał z montażem.'),
  ]),
  ...day(23, [], [
    learn('tynki-wykonanie', 'Tynki i mikrocement z wykonaniem', undefined, [cases]),
    learn('okna', 'Dekoracje okienne: tkaniny, szycie, karnisze', undefined, [cases]),
    learn('niestandardowe', 'Realizacje niestandardowe', undefined, [cases]),
  ]),
  ...day(24, [], [
    learn('vat', 'VAT, dojazd i minimum zlecenia', undefined, [rules('montaz-uslugi', 'Zasady: montaż i usługi')]),
    assess('obserwacja', 'Obserwacja przy kliencie z listą kontrolną', 'Obsługujesz klientów w salonie samodzielnie, opiekun obserwuje.'),
  ]),
  ...day(25, [], [
    learn('wzorniki', 'Wypożyczenie wzorników i porady techniczne', undefined, [cases, library]),
    quizStep('S5', 'Sprawdzian 3: architekci i montaż'),
    assess('ocena-t5', 'Ocena odpowiedzi i ofert z tygodnia 5', 'Do dziś opiekun ma ocenione 10 odpowiedzi na maile i 3 oferty.'),
  ]),

  // ─── Tydzień 6: samodzielna praca i zaliczenie ─────────────────────────────
  ...day(26, [], [
    learn('organizacja', 'Organizacja pracy: skrzynki, kalendarz, zastępstwo', undefined, [rules('zasady-ogolne', 'Zasady firmy i rola')]),
    task('kanaly', 'Pracuj samodzielnie we wszystkich kanałach', 'Salon, obie skrzynki, telefon, zamówienia ze sklepu.'),
  ]),
  ...day(27, [], [
    learn('powtorka-obsluga', 'Powtórka słabszych tematów', 'Według wyników sprawdzianów.', [{ label: 'Wszystkie zasady', href: '/knowledge/rules' }]),
    task('dostawcy-3', 'Uzupełnij pozostałych dostawców bez danych', undefined, [suppliers]),
  ]),
  ...day(28, [], [
    practice('wyliczenia-2', 'Powtórka wyliczeń: rolki, listwy, farba, tkaniny'),
    quizStep('S6', 'Sprawdzian 4: wszystkie zasady obsługi'),
  ]),
  ...day(29, [], [
    quizStep('FINAL', 'Quiz końcowy: 40 pytań, próg 85%'),
  ]),
  ...day(30, [], [
    meeting('podsumowanie', 'Rozmowa podsumowująca z Piotrem', 'Status „gotowość do samodzielnej obsługi klienta” i prawo edycji w IdoSell.'),
  ]),
]
