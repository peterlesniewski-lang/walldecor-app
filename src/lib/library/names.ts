import { normalize } from '@/lib/loans/model'

// Whole names only. A manually assigned producer always wins over the import dictionary.
const producers = [
  '1838 Wallcoverings',
  'ACM',
  'Anna French',
  'Anthology',
  'Arte',
  'Boråstapeter',
  'Carl Robinson',
  'Carlucci',
  'Casadeco',
  'Casamance',
  'Caselio',
  'Christian Lacroix',
  'Cole & Son',
  'Collins & Company',
  'Coordonné',
  'Cristiana Masi',
  'Decori & Decori',
  'Designers Guild',
  'Eijffinger',
  'Emil & Hugo',
  'Engblad & Co',
  'Esta Home',
  'Galerie',
  'Giardini',
  'Graham & Brown',
  'Grandeco',
  'Guy Masureel',
  'Harlequin',
  'Hohenberger',
  'HookedOnWalls',
  'Inkiostro Bianco',
  'JV',
  'JWall',
  'Jane Churchill',
  'KT Exclusive',
  'Khroma',
  'Kirkby Design',
  'Les Dominotiers',
  'Limonta',
  'Littlephant',
  'Lizzo',
  'Manuel Canovas',
  'Marburg',
  'Masureel',
  'Matthew Williamson',
  'Mindthegap',
  'Morris & Co',
  'Mr Perswall',
  'Nina Campbell',
  'Nobilis',
  'Omexco',
  'One Wall Design',
  'Osborne & Little',
  'Pierre Frey',
  'Prestige Wallcoverings',
  'Ralph Lauren',
  'Rasch',
  'Rasch Textil',
  'Rebel Walls',
  'Roberto Cavalli',
  'Romo',
  'Sandberg',
  'Sanderson',
  'Scion',
  'Seabrook Designs',
  'Sirpi',
  'Texam',
  'Texdecor',
  'Thibaut',
  'Tiffany Designs',
  'Versace Home',
  'Villa Nova',
  'Vinylpex',
  'Wall&Deco',
  'WallCraft',
  'Wallart',
  'Wallcolors',
  'Wallfix',
  'Wallquest',
  'Walltextile',
  'York',
  'Zambaiti',
  'Zimmer + Rohde',
  'Zinc',
  'Zoffany',
  'Élitis',
]
const dictionary = new Map(producers.map((s) => [normalize(s), s]))

export function parts(name: string, assigned: string) {
  const words = name.trim().split(/\s+/)
  const key = normalize(assigned)
  const matches: { brand: string; title: string }[] = []
  for (const end of [false, true]) {
    for (let n = Math.min(words.length - 1, 6); n > 0; n--) {
      const edge = normalize((end ? words.slice(-n) : words.slice(0, n)).join(' '))
      const brand = key ? (edge === key ? assigned : '') : dictionary.get(edge)
      if (!brand) continue
      const title = (end ? words.slice(0, -n) : words.slice(n)).join(' ').replace(/^[-–—]\s+|\s+[-–—]$/g, '')
      if (title && !/^[-–—]+$/.test(title)) matches.push({ brand, title })
      break
    }
  }
  if (matches.length === 1) return matches[0]
  return { brand: assigned, title: name }
}

export function fullName(title: string, brand: string) {
  if (!brand || parts(title, brand).title !== title || normalize(title) === normalize(brand)) return title
  return brand + ' ' + title
}

const collator = new Intl.Collator('pl', { numeric: true, sensitivity: 'base' })
type Label = { brand: string; title: string }
export function compareLabels(a: Label, b: Label, field: keyof Label, descending: boolean) {
  if (field === 'brand' && !!a.brand !== !!b.brand) return a.brand ? -1 : 1
  const other = field === 'brand' ? 'title' : 'brand'
  return (descending ? -1 : 1) * collator.compare(a[field], b[field]) || collator.compare(a[other], b[other])
}
