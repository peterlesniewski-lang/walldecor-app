import { INSTALLATION_MAX_FILE_BYTES } from '@/lib/installation-media/limits'

export const photoMime = 'image/jpeg,image/png,image/webp'
export const photoLimit = 4
export const photoHint = 'Do 4 zdjęć w formacie JPG, PNG lub WebP. Maksymalnie 10 MB na zdjęcie. Bez plików PDF.'

export function photoError(file: File, count = 0) {
  if (count >= photoLimit) return 'Możesz dodać maksymalnie 4 zdjęcia.'
  if (!photoMime.split(',').includes(file.type)) return 'Wybierz zdjęcie JPG, PNG lub WebP. Pliki PDF nie są obsługiwane.'
  if (file.size > INSTALLATION_MAX_FILE_BYTES) return 'Zdjęcie jest za duże. Maksymalny rozmiar to 10 MB.'
  if (file.size === 0) return 'Plik jest pusty. Wybierz inne zdjęcie.'
}
