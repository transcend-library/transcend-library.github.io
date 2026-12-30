// The social preview image for each note (what Discord, Tumblr etc. show with a link).
// Based on Quartz's default design, with headings close to the main site's
// (h1 and h2 in _sass/base.scss), but all in Inter. It comes from the theme fonts in quartz.config.yaml.
// Drawn by Satori, which supports only some CSS: https://github.com/vercel/satori#css

const heading = { fontFamily: "Inter", fontWeight: 700, lineHeight: 1.25, letterSpacing: "-0.01em" }
const h1 = { ...heading, textTransform: "lowercase" }
const h2 = heading

const clamp = (lines: number) => ({
  margin: 0,
  display: "-webkit-box",
  WebkitBoxOrient: "vertical",
  WebkitLineClamp: lines,
  overflow: "hidden",
  textOverflow: "ellipsis",
})

export function ogImage({ cfg, userOpts, title, description, fileData, iconBase64 }: any) {
  const colors = cfg.theme.colors[userOpts.colorScheme]
  const body = cfg.theme.typography.body
  const rawDate = fileData.dates?.modified ?? fileData.dates?.created
  const date = rawDate?.toLocaleDateString(cfg.locale, {
    year: "numeric",
    month: "short",
    day: "2-digit",
  })
  const tags: string[] = fileData.frontmatter?.tags ?? []

  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        height: "100%",
        width: "100%",
        backgroundColor: colors.light,
        padding: "2.5rem",
        fontFamily: typeof body === "string" ? body : body.name,
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: "1rem", marginBottom: "0.5rem" }}>
        {iconBase64 && <img src={iconBase64} alt="" width={56} height={56} />}
        <div style={{ display: "flex", fontSize: 32, color: colors.gray }}>{cfg.baseUrl}</div>
      </div>
      <div style={{ display: "flex", marginTop: "1.5rem", marginBottom: "1.75rem" }}>
        <h1 style={{ ...clamp(2), ...h1, fontSize: title.length > 32 ? 62 : 72, color: colors.dark }}>
          {title}
        </h1>
      </div>
      <div style={{ display: "flex", flex: 1 }}>
        <h2 style={{ ...clamp(3), ...h2, fontSize: 38, color: colors.darkgray }}>{description}</h2>
      </div>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          marginTop: "2rem",
          paddingTop: "2rem",
          borderTop: `1px solid ${colors.lightgray}`,
          color: colors.gray,
          fontSize: 28,
        }}
      >
        <div style={{ display: "flex" }}>{date ?? ""}</div>
        <div style={{ display: "flex", gap: "0.5rem", justifyContent: "flex-end", maxWidth: "60%" }}>
          {tags.slice(0, 3).map((tag) => (
            <div
              style={{
                display: "flex",
                padding: "0.5rem 1rem",
                backgroundColor: colors.highlight,
                color: colors.secondary,
                borderRadius: "10px",
                fontSize: 24,
              }}
            >
              {`#${tag}`}
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
