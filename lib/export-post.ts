// Exportação do post para quem publica/agenda em outra ferramenta (freelancer, mLabs, Meta Business Suite).
type ExportablePost = {
  title: string;
  hook: string;
  caption: string;
  hashtags: string[];
  cta: { channel: string; text: string };
  audio: { kind: string; name: string };
  scheduledFor: number;
  format: string;
  takes: Array<{ kind: string; start: number; end: number; overlay: string; url: string | null }>;
};

function download(filename: string, content: string, type: string) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const slug = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 40);

// M4: segundos com vírgula ("1,5 s") e formato por extenso no texto exportado.
const sec = (n: number) => `${n.toFixed(1).replace(".", ",")} s`;
const FORMAT_LABEL: Record<string, string> = { reel: "Reel", carrossel: "carrossel", foto: "foto" };

export function postAsText(post: ExportablePost, business: string): string {
  const when = new Date(post.scheduledFor).toLocaleString("pt-BR", {
    timeZone: "America/Sao_Paulo",
    dateStyle: "full",
    timeStyle: "short",
  });
  const cuts = post.takes
    .map(
      (t, i) =>
        `${i + 1}. ${t.kind === "video" ? `vídeo ${sec(t.start)} → ${sec(t.end)}` : `foto (${sec(t.end - t.start)})`}${t.overlay ? ` · texto: "${t.overlay}"` : ""}${t.url ? `\n   ${t.url}` : ""}`,
    )
    .join("\n");
  return [
    `${business}: ${post.title} (${FORMAT_LABEL[post.format] ?? post.format})`,
    `Agendado para: ${when}`,
    "",
    `GANCHO (3s): ${post.hook}`,
    "",
    "LEGENDA:",
    post.caption,
    "",
    post.hashtags.join(" "),
    "",
    `CHAMADA: ${post.cta.text} (${post.cta.channel})`,
    `ÁUDIO: ${post.audio.name} (${post.audio.kind})`,
    "",
    "CORTES (na ordem, mídia real da biblioteca):",
    cuts,
  ].join("\n");
}

export function downloadPostText(post: ExportablePost, business: string) {
  download(`${slug(post.title)}.txt`, postAsText(post, business), "text/plain;charset=utf-8");
}

export function downloadPostIcs(post: ExportablePost, business: string) {
  const fmt = (ts: number) =>
    new Date(ts)
      .toISOString()
      .replace(/[-:]/g, "")
      .replace(/\.\d{3}/, "");
  const esc = (s: string) => s.replace(/\\/g, "\\\\").replace(/\n/g, "\\n").replace(/,/g, "\\,").replace(/;/g, "\\;");
  const ics = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Boca a Boca//PT-BR",
    "BEGIN:VEVENT",
    `UID:${slug(post.title)}-${post.scheduledFor}@bocaaboca`,
    `DTSTAMP:${fmt(Date.now())}`,
    `DTSTART:${fmt(post.scheduledFor)}`,
    `DTEND:${fmt(post.scheduledFor + 15 * 60000)}`,
    `SUMMARY:${esc(`Postar: ${post.title} (${business})`)}`,
    `DESCRIPTION:${esc(postAsText(post, business))}`,
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");
  download(`${slug(post.title)}.ics`, ics, "text/calendar;charset=utf-8");
}
