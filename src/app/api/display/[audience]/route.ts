import { command } from '@/lib/display/http'
export async function POST(request: Request, { params }: { params: Promise<{ audience: string }> }) {
  return command(request, (await params).audience)
}
