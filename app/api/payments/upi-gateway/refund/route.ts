export async function POST() {
  return Response.json({ error: 'GATEWAY_DISABLED' }, { status: 410 });
}
export const GET = POST;
