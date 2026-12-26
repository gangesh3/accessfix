import { NextResponse } from "next/server";
import { DEMO_SITES } from "@/lib/demos";

export async function GET() {
  return NextResponse.json({
    demos: DEMO_SITES.map(({ id, name, sector, url, tagline, story }) => ({
      id,
      name,
      sector,
      url,
      tagline,
      story,
    })),
  });
}
