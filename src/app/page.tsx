import { AccessFixStudio } from "@/components/AccessFixStudio";
import { DEMO_SITES } from "@/lib/demos";

export default function Home() {
  const demoSummaries = DEMO_SITES.map(
    ({ id, name, sector, url, tagline, story }) => ({
      id,
      name,
      sector,
      url,
      tagline,
      story,
    })
  );

  return <AccessFixStudio demos={demoSummaries} />;
}
