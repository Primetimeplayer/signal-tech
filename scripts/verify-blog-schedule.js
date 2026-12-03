import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { SITE, blogNowFromArgs, isBlogPublished, loadBlogPosts, readBlogPostSources } from './build-static-pages.js';

function inspectBlogSchedule({ root, now = new Date() }) {
  const contentDir = path.join(root, 'content', 'blog');
  const published = loadBlogPosts(contentDir, { now });
  const hidden = readBlogPostSources(contentDir).filter(({ date }) => !isBlogPublished(date, now));
  const publicDir = path.join(root, 'public');
  const read = (file) => {
    const location = path.join(publicDir, file);
    return fs.existsSync(location) ? fs.readFileSync(location, 'utf8') : '';
  };
  const index = read('blog.html');
  const feed = read('feed.xml');
  const sitemap = read('sitemap.xml');
  const worker = read('sw.js');
  const problems = [];

  for (const [posts, shouldExist] of [[published, true], [hidden, false]]) {
    for (const { slug } of posts) {
      const route = `/blog/${slug}`;
      const page = `blog/${slug}.html`;
      const url = `${SITE}${route}`;
      const outputs = {
        [page]: fs.statSync(path.join(publicDir, page), { throwIfNoEntry: false })?.isFile() === true,
        'blog.html': index.includes(`href="${route}"`),
        'feed.xml': feed.includes(`<link>${url}</link>`),
        'sitemap.xml': sitemap.includes(`<loc>${url}</loc>`),
        'sw.js': worker.includes(`./${page}`),
      };
      for (const [file, exists] of Object.entries(outputs)) {
        if (exists !== shouldExist) {
          problems.push(`${slug}: ${shouldExist ? 'missing from' : 'visible before its publish time in'} public/${file}`);
        }
      }
    }
  }
  return { problems, published: published.length, hidden: hidden.length };
}

export function findBlogScheduleProblems(options) {
  return inspectBlogSchedule(options).problems;
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  try {
    const root = fileURLToPath(new URL('../', import.meta.url));
    const now = blogNowFromArgs(process.argv.slice(2));
    const { problems, published, hidden } = inspectBlogSchedule({ root, now });
    if (problems.length) {
      problems.forEach((problem) => console.error(problem));
      process.exitCode = 1;
    } else {
      console.log(`Blog schedule OK (${published} published, ${hidden} hidden).`);
    }
  } catch (err) {
    console.error(err.message);
    process.exitCode = 1;
  }
}
