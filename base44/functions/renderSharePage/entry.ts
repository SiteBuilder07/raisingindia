import { createClientFromRequest } from 'npm:@base44/sdk@0.8.40';

// Public endpoint: serves a standalone HTML page with the correct social media
// meta tags for any published article. Social crawlers read the meta tags and
// render a preview card; human visitors are redirected to the real article.
const SITE_ORIGIN = 'https://raisingindia.net';

const escapeHtml = (value: unknown): string => {
  if (typeof value !== 'string') return '';
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
};

// Category-based fallback images (mirrors src/lib/categoryImages.js) so every
// article gets a social preview image even without its own cover_image.
const CATEGORY_IMAGES: Record<string, string> = {
  newborn:        'https://images.unsplash.com/photo-1546015720-b8b30df5aa27?auto=format&fit=crop&w=800&q=80',
  toddler:        'https://images.unsplash.com/photo-1607582544161-7e8be4b6e60c?auto=format&fit=crop&w=800&q=80',
  education:      'https://images.unsplash.com/photo-1571260899304-425eee4c7efc?auto=format&fit=crop&w=800&q=80',
  health:         'https://images.unsplash.com/photo-1559757175-5700dde675bc?auto=format&fit=crop&w=800&q=80',
  activities:     'https://images.unsplash.com/photo-1596464716127-f2a82984de30?auto=format&fit=crop&w=800&q=80',
  nutrition:      'https://images.unsplash.com/photo-1631452180519-c014fe946bc7?auto=format&fit=crop&w=800&q=80',
  teen:           'https://images.unsplash.com/photo-1573497019418-b400bb3ab074?auto=format&fit=crop&w=800&q=80',
  parenting:      'https://images.unsplash.com/photo-1542037104857-ffbb0b9155fb?auto=format&fit=crop&w=800&q=80',
  motherhood:     'https://images.unsplash.com/photo-1559757175-5700dde675bc?auto=format&fit=crop&w=800&q=80',
  mental_health:  'https://images.unsplash.com/photo-1474418397763-88e81ad5e2c4?auto=format&fit=crop&w=800&q=80',
};
const DEFAULT_CATEGORY_IMAGE = CATEGORY_IMAGES.parenting;

// Strips HTML tags and collapses whitespace to derive a text summary.
const stripHtml = (html: string): string =>
  html.replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();

// Meta tag content must sit on one line; stored descriptions often contain
// newlines that break the attribute.
const oneLine = (text: string): string => text.replace(/\s+/g, ' ').trim();

// Uploaded files live behind a 302 redirect to the media host. Several social
// crawlers (WhatsApp especially) will not follow that hop for og:image and then
// show no thumbnail, so point at the final public URL directly.
const publicImageUrl = (url: string): string => {
  const match = /^https:\/\/base44\.app\/api\/apps\/[^/]+\/files\/mp\/public\/([^/]+)\/(.+)$/.exec(url);
  return match ? `https://media.base44.com/images/public/${match[1]}/${match[2]}` : url;
};

export default async function (req: Request): Promise<Response> {
  try {
    const base44 = createClientFromRequest(req);
    const url = new URL(req.url);

    // Social crawlers send GET requests with the slug/podcast_id as a query param.
    // SDK invocations pass it in the body. Read the body once.
    const body = await req.json().catch(() => ({}));
    const slug = url.searchParams.get('slug') || body?.slug;
    const podcastId = url.searchParams.get('podcast_id') || body?.podcast_id;

    if (podcastId) {
      const podcast = await base44.asServiceRole.entities.Podcast.get(podcastId).catch(() => null);
      if (!podcast) {
        return new Response('Podcast not found', { status: 404 });
      }
      const pTitle = escapeHtml(podcast.title || 'RaisingIndia Podcast');
      const pDesc = escapeHtml(oneLine(podcast.description || 'Listen to the RaisingIndia podcast').slice(0, 300));
      const pImage = escapeHtml(publicImageUrl(podcast.cover_image || DEFAULT_CATEGORY_IMAGE));
      const pUrl = `${SITE_ORIGIN}/PodcastEpisode?id=${encodeURIComponent(podcast.id)}`;
      const pShareUrl = `${SITE_ORIGIN}/functions/renderSharePage?podcast_id=${encodeURIComponent(podcast.id)}`;

      const pHtml = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>${pTitle}</title>
  <meta name="description" content="${pDesc}">
  <link rel="canonical" href="${pShareUrl}">
  <meta property="og:type" content="article">
  <meta property="og:title" content="${pTitle}">
  <meta property="og:description" content="${pDesc}">
  <meta property="og:image" content="${pImage}">
  <meta name="twitter:image" content="${pImage}">
  <meta property="og:url" content="${pShareUrl}">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="${pTitle}">
  <meta name="twitter:description" content="${pDesc}">
  <meta property="og:site_name" content="RaisingIndia">
  <meta property="og:image:secure_url" content="${pImage}">
  <script>location.replace(${JSON.stringify(pUrl)});</script>
</head>
<body>
  <noscript>
    <p>This episode has moved. <a href="${pUrl}">Listen on RaisingIndia</a>.</p>
  </noscript>
</body>
</html>`;

      return new Response(pHtml, {
        status: 200,
        headers: { 'Content-Type': 'text/html; charset=utf-8' },
      });
    }

    if (!slug || typeof slug !== 'string') {
      return new Response('Missing slug parameter', { status: 400 });
    }

    const matches = await base44.asServiceRole.entities.Article.filter({ slug }, '-published_date', 1);
    const article = matches[0];

    if (!article || article.status !== 'published') {
      return new Response('Article not found', { status: 404 });
    }

    const title = escapeHtml(article.title || 'RaisingIndia');
    const description = escapeHtml(
      oneLine(article.summary || stripHtml(article.content || '')).slice(0, 300)
    );
    const image = escapeHtml(
      publicImageUrl(article.cover_image || CATEGORY_IMAGES[article.category] || DEFAULT_CATEGORY_IMAGE)
    );
    const articleUrl = `${SITE_ORIGIN}/article/${encodeURIComponent(slug)}`;
    const shareUrl = `${SITE_ORIGIN}/functions/renderSharePage?slug=${encodeURIComponent(slug)}`;

    const imageTags = `<meta property="og:image" content="${image}">\n  <meta name="twitter:image" content="${image}">`;

    const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>${title}</title>
  <meta name="description" content="${description}">
  <link rel="canonical" href="${shareUrl}">
  <meta property="og:type" content="article">
  <meta property="og:title" content="${title}">
  <meta property="og:description" content="${description}">
  ${imageTags}
  <meta property="og:url" content="${shareUrl}">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="${title}">
  <meta name="twitter:description" content="${description}">
  <meta property="og:site_name" content="RaisingIndia">
  <meta property="og:image:secure_url" content="${image}">
  <script>location.replace(${JSON.stringify(articleUrl)});</script>
</head>
<body>
  <noscript>
    <p>This article has moved. <a href="${articleUrl}">Continue reading on RaisingIndia</a>.</p>
  </noscript>
</body>
</html>`;

    return new Response(html, {
      status: 200,
      headers: { 'Content-Type': 'text/html; charset=utf-8' },
    });
  } catch (error) {
    console.error('renderSharePage failed:', error);
    return Response.json({ error: 'Something went wrong.' }, { status: 500 });
  }
}