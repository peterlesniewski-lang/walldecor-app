import { download } from '@/lib/display/http'
export async function GET(request: Request, { params }: { params: Promise<{ audience: string }> }) {
  return download(request, (await params).audience)
}
