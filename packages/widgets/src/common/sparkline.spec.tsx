import { MantineProvider } from "@mantine/core";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { Sparkline } from "./sparkline";

const render = (props: Partial<Parameters<typeof Sparkline>[0]>) =>
  renderToStaticMarkup(
    <MantineProvider>
      <Sparkline series={[{ values: [10, 95, 20], color: "blue.5" }]} yDomain={[0, 100]} {...props} />
    </MantineProvider>,
  );

describe("Sparkline colorStops", () => {
  it("paints the line with its series color when there are no stops", () => {
    expect(render({})).not.toContain("userSpaceOnUse");
  });

  it("paints the line by height, against the range that is drawn", () => {
    const domains: (readonly [number, number])[] = [];
    const html = render({
      series: [{ values: [10, 200], color: "blue.5" }],
      colorStops: (domain) => {
        domains.push(domain);
        return [
          { offset: 0, color: "#ff0000" },
          { offset: 1, color: "#00ff00" },
        ];
      },
    });

    // The range widened to hold 200, so the thresholds must be placed on the wider one.
    expect(domains).toEqual([[0, 200]]);
    const id = /<linearGradient id="([^"]+-stroke)"/.exec(html)?.[1];
    expect(id).toBeDefined();
    expect(html).toContain(`stroke="url(#${id})"`);
    expect(html).toContain('stop-color="#ff0000"');
  });
});
