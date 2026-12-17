export const WAIT_FOR_CONTENT_JS = `(async function(){
  const delay = ms => new Promise(r => setTimeout(r, ms));
  const contentSel = ".body.markup,.available-content,.post-content,article [data-testid='post-body'],article";
  let lastLen = 0;
  let stable = 0;
  for (let i = 0; i < 40 && stable < 4; i++) {
    var el = document.querySelector(contentSel);
    var len = el ? (el.innerText || "").trim().length : 0;
    if (len > lastLen) {
      lastLen = len;
      stable = 0;
    } else {
      stable++;
    }
    await delay(500);
  }
})()`;

export const SCROLL_FOR_IMAGES_JS = `(async function(){
  const delay = ms => new Promise(r => setTimeout(r, ms));
  const waitImg = (img) => new Promise(function(resolve){
    if(img.complete && img.naturalWidth > 0) return resolve();
    img.addEventListener("load", resolve, { once: true });
    img.addEventListener("error", resolve, { once: true });
    setTimeout(resolve, 8000);
  });

  function hydrateImages(root){
    root.querySelectorAll("img").forEach(function(img){
      img.loading = "eager";
      img.removeAttribute("loading");
      var ds = img.getAttribute("data-src") || img.getAttribute("data-lazy-src") || img.getAttribute("data-original");
      if(ds && (!img.src || img.src.indexOf("data:") === 0)) img.src = ds;
      if(!img.getAttribute("src") && img.currentSrc) img.setAttribute("src", img.currentSrc);
    });
  }

  let stable = 0;
  let lastHeight = 0;
  for (let pass = 0; pass < 20 && stable < 3; pass++) {
    hydrateImages(document);
    const h = document.body.scrollHeight;
    if (h === lastHeight) stable++;
    else { stable = 0; lastHeight = h; }
    for (let y = 0; y < h; y += 600) {
      window.scrollTo(0, y);
      await delay(120);
      hydrateImages(document);
    }
    window.scrollTo(0, 0);
    await delay(400);
  }

  hydrateImages(document);
  await Promise.all(Array.from(document.querySelectorAll("img")).map(waitImg));
  await delay(500);
})()`;

export const PREPARE_ARTICLE_JS = `(function(){
  function score(el){
    return (el.innerText||"").trim().length +
      el.querySelectorAll("p").length*300 +
      el.querySelectorAll("img").length*150;
  }

  function formatDate(raw){
    if(!raw) return "";
    try {
      var d = new Date(raw);
      if(!isNaN(d.getTime())) {
        return d.toLocaleDateString("en-US",{year:"numeric",month:"short",day:"2-digit"});
      }
    } catch(e) {}
    return raw.trim();
  }

  function metaContent(prop){
    var el = document.querySelector('meta[property="'+prop+'"], meta[name="'+prop+'"]');
    return el && el.content ? el.content.trim() : "";
  }

  function isNoiseLink(text){
    return /^(subscribe|sign in|sign up|share|like|comment|restack|view comments)/i.test(text);
  }

  function findTitleNearBody(bodyEl){
    if(!bodyEl) return null;
    var root = bodyEl.closest("article") || bodyEl.closest("main") || bodyEl.parentElement || document.body;
    var h1s = Array.from(root.querySelectorAll("h1"));
    var preceding = h1s.filter(function(h){
      return !!(bodyEl.compareDocumentPosition(h) & Node.DOCUMENT_POSITION_PRECEDING);
    });
    if(preceding.length) return preceding[preceding.length - 1];
    var sel = document.querySelector(
      "h1.post-title, h1[class*='post-title'], h1[class*='postTitle'], .post-header h1"
    );
    return sel || h1s[0] || document.querySelector("h1");
  }

  function findLinkWithText(text, beforeNode){
    if(!text) return null;
    var links = Array.from(document.querySelectorAll("a"));
    for(var i = links.length - 1; i >= 0; i--){
      var a = links[i];
      if(beforeNode && !(a.compareDocumentPosition(beforeNode) & Node.DOCUMENT_POSITION_FOLLOWING)) continue;
      if((a.innerText || "").trim() === text && !isNoiseLink(text)) return a;
    }
    return null;
  }

  function findPublication(titleEl, bodyEl){
    if(bodyEl && titleEl) {
      var root = bodyEl.closest("article") || bodyEl.closest("main") || document.body;
      var h1s = Array.from(root.querySelectorAll("h1"));
      for(var i = 0; i < h1s.length; i++){
        if(h1s[i] === titleEl) break;
        var earlier = h1s[i];
        var text = (earlier.innerText || "").trim();
        if(!text || text === titleEl.innerText.trim()) continue;
        var link = earlier.closest("a") || earlier.querySelector("a") || findLinkWithText(text, titleEl);
        var pubUrl = link ? link.href : "";
        if(!pubUrl) {
          try {
            var canonical = document.querySelector("link[rel='canonical']");
            if(canonical && canonical.href) pubUrl = new URL(canonical.href).origin;
          } catch(e){}
        }
        return { publication: text, publicationUrl: pubUrl };
      }
    }

    if(titleEl) {
      var el = titleEl;
      for(var depth = 0; depth < 8 && el; depth++){
        var sib = el.previousElementSibling;
        while(sib){
          var links = sib.matches("a") ? [sib] : Array.from(sib.querySelectorAll("a"));
          for(var i = links.length - 1; i >= 0; i--){
            var a = links[i];
            var text = (a.innerText || "").trim();
            if(text && text.length < 120 && !isNoiseLink(text) && text !== (titleEl.innerText || "").trim()) {
              return { publication: text, publicationUrl: a.href || "" };
            }
          }
          sib = sib.previousElementSibling;
        }
        el = el.parentElement;
      }

      var scope = titleEl.closest("article, main") || document;
      var allLinks = Array.from(scope.querySelectorAll("a"));
      for(var j = allLinks.length - 1; j >= 0; j--){
        var la = allLinks[j];
        if(!(la.compareDocumentPosition(titleEl) & Node.DOCUMENT_POSITION_FOLLOWING)) continue;
        var lt = (la.innerText || "").trim();
        if(!lt || lt.length > 80 || isNoiseLink(lt) || lt === (titleEl.innerText || "").trim()) continue;
        if(/substack\\.com\\/home\\/post/i.test(la.href || "")) continue;
        return { publication: lt, publicationUrl: la.href || "" };
      }
    }

    var site = metaContent("og:site_name");
    if(site) {
      var ogUrl = metaContent("og:url");
      return {
        publication: site,
        publicationUrl: ogUrl ? (function(){ try { return new URL(ogUrl).origin; } catch(e){ return ogUrl; } })() : ""
      };
    }
    return null;
  }

  function pickAuthorLink(root){
    if(!root) return null;
    var selectors = [
      "a[href*='/@']",
      "a[href*='substack.com/profile']",
      "a[href*='/profile/']",
      "a[href*='/about']",
      "[class*='byline'] a",
      "[class*='author'] a",
      "[class*='Contributor'] a",
      "a[rel='author']"
    ];
    for(var i = 0; i < selectors.length; i++){
      var a = root.querySelector(selectors[i]);
      if(a && (a.innerText || "").trim() && !isNoiseLink(a.innerText.trim())) return a;
    }
    return null;
  }

  function pickDate(root){
    if(!root) return "";
    var time = root.querySelector("time[datetime]");
    if(time) return formatDate(time.getAttribute("datetime") || time.innerText);
    var text = (root.innerText || "").trim();
    var m = text.match(/\\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\\.?\\s+\\d{1,2},?\\s+\\d{4}\\b/i);
    if(m) return m[0];
    return "";
  }

  function lca(a, b){
    if(!a || !b) return null;
    var seen = new Set();
    for(var n = a; n; n = n.parentElement) seen.add(n);
    for(var m = b; m; m = m.parentElement) if(seen.has(m)) return m;
    return null;
  }

  function directChild(ancestor, el){
    var n = el;
    while(n && n.parentElement !== ancestor) n = n.parentElement;
    return n;
  }

  function extractHeaderBlocks(titleEl, bodyEl){
    if(!titleEl || !bodyEl) return null;
    var ancestor = lca(titleEl, bodyEl);
    if(!ancestor) return null;
    var titleBlock = directChild(ancestor, titleEl);
    var bodyBlock = directChild(ancestor, bodyEl);
    if(!titleBlock || !bodyBlock || titleBlock === bodyBlock) return null;
    var beforeTitle = [], afterTitle = [];
    var seenTitle = false;
    for(var i = 0; i < ancestor.children.length; i++){
      var ch = ancestor.children[i];
      if(ch === titleBlock){ seenTitle = true; continue; }
      if(!seenTitle) beforeTitle.push(ch);
      else if(ch === bodyBlock) break;
      else afterTitle.push(ch);
    }
    return { beforeTitle: beforeTitle, afterTitle: afterTitle };
  }

  function isArticleType(d){
    if(!d) return false;
    var t = d["@type"];
    var types = Array.isArray(t) ? t : [t];
    return types.some(function(x){
      return x && /NewsArticle|BlogPosting|Article|SocialMediaPosting/i.test(String(x));
    });
  }

  function applyJsonLd(meta){
    try {
      document.querySelectorAll('script[type="application/ld+json"]').forEach(function(s){
        var data = JSON.parse(s.textContent);
        var items = data["@graph"] || [data];
        items.forEach(function(d){
          if(!d) return;
          var article = isArticleType(d) ? d : (d.mainEntity && isArticleType(d.mainEntity) ? d.mainEntity : null);
          if(!article) return;
          if(!meta.title && article.headline) meta.title = article.headline;
          if(!meta.subtitle && article.alternativeHeadline) meta.subtitle = article.alternativeHeadline;
          if(!meta.subtitle && article.description && article.description.length < 250) meta.subtitle = article.description;
          if(!meta.author && article.author){
            var au = Array.isArray(article.author) ? article.author[0] : article.author;
            meta.author = typeof au === "string" ? au : (au.name || "");
            if(typeof au === "object"){
              if(au.url) meta.authorUrl = au.url;
              else if(au.sameAs) meta.authorUrl = au.sameAs;
            }
          }
          if(!meta.date && article.datePublished) meta.date = formatDate(article.datePublished);
          if(!meta.publication && article.publisher){
            meta.publication = typeof article.publisher === "string" ? article.publisher : (article.publisher.name || "");
            if(typeof article.publisher === "object" && article.publisher.url) meta.publicationUrl = article.publisher.url;
          }
        });
      });
    } catch(e){}
  }

  function findAuthorUrl(name){
    if(!name) return "";
    var links = Array.from(document.querySelectorAll("a"));
    for(var i = 0; i < links.length; i++){
      var a = links[i];
      if((a.innerText || "").trim() === name && a.href) return a.href;
    }
    for(var j = 0; j < links.length; j++){
      var la = links[j];
      if((la.innerText || "").trim().indexOf(name) >= 0 && la.href && !isNoiseLink(la.innerText.trim())) return la.href;
    }
    return "";
  }

  function applyHeadMeta(meta){
    if(!meta.title){
      var og = metaContent("og:title");
      if(og) meta.title = og.replace(/\\s[-–—|]\\s*(by|from).*/i, "").trim();
    }
    if(!meta.publication) meta.publication = metaContent("og:site_name") || "";
    if(!meta.publicationUrl){
      try {
        var ogUrl = metaContent("og:url");
        var canon = document.querySelector("link[rel='canonical']");
        meta.publicationUrl = ogUrl ? new URL(ogUrl).origin : (canon && canon.href ? new URL(canon.href).origin : "");
      } catch(e){}
    }
    if(!meta.subtitle){
      var desc = metaContent("og:description") || metaContent("description") || "";
      if(desc && desc.length < 250 && desc !== meta.title) meta.subtitle = desc;
    }
    if(!meta.author){
      meta.author = metaContent("author") || metaContent("article:author") || metaContent("twitter:creator") || "";
      meta.author = meta.author.replace(/^@/, "");
    }
    if(!meta.date){
      meta.date = formatDate(
        metaContent("article:published_time") || metaContent("published_time") || metaContent("og:updated_time")
      );
    }
    var dt = document.title || "";
    var by = dt.match(/\\s[-–—]\\sby\\s([^|·]+)/i);
    if(!meta.author && by) meta.author = by[1].trim();
    var pub = dt.match(/[|·]\\s*(.+)$/);
    if(!meta.publication && pub) meta.publication = pub[1].trim();
    if(!meta.authorUrl && meta.author) meta.authorUrl = findAuthorUrl(meta.author);
  }

  function enrichMetaFromBlocks(meta, titleEl, bodyEl){
    var blocks = extractHeaderBlocks(titleEl, bodyEl);
    if(!blocks) return;
    blocks.beforeTitle.forEach(function(b){
      if(meta.publication) return;
      var link = b.querySelector("a") || (b.matches("a") ? b : null);
      if(link && (link.innerText || "").trim() && !isNoiseLink(link.innerText.trim())){
        meta.publication = link.innerText.trim();
        meta.publicationUrl = link.href || meta.publicationUrl;
      }
    });
    blocks.afterTitle.forEach(function(b){
      if(!meta.subtitle){
        var h = b.querySelector("h2,h3,h4");
        if(h) meta.subtitle = h.innerText.trim();
        else {
          var t = (b.innerText || "").trim();
          if(t && t.length < 250 && !pickAuthorLink(b) && !b.querySelector("time")) meta.subtitle = t.split("\\n")[0].trim();
        }
      }
      if(!meta.author){
        var auth = pickAuthorLink(b);
        if(auth){ meta.author = auth.innerText.trim(); meta.authorUrl = auth.href || ""; }
      }
      if(!meta.date) meta.date = pickDate(b);
    });
  }

  function stripHeaderNoise(root){
    if(!root) return;
    ["button","form","input","svg","img","[class*='share' i]","[class*='subscribe' i]",
     "[class*='restack' i]","[class*='comment' i]","[class*='like' i]","[class*='count' i]"
    ].forEach(function(sel){
      root.querySelectorAll(sel).forEach(function(el){ el.remove(); });
    });
  }

  function buildAttributionHeader(titleEl, bodyEl, meta){
    var header = document.createElement("header");
    header.style.cssText = "margin:0 0 1.5em;padding-bottom:1em;border-bottom:1px solid #ddd;";
    var blocks = extractHeaderBlocks(titleEl, bodyEl);
    var headerText = "";

    if(blocks){
      blocks.beforeTitle.forEach(function(b){
        stripHeaderNoise(b);
        var link = b.querySelector("a") || (b.matches("a") ? b : null);
        if(link && (link.innerText || "").trim() && !isNoiseLink(link.innerText.trim())){
          var pp = document.createElement("p");
          pp.style.cssText = "font-size:13px;color:#666;margin:0 0 .6em;font-weight:600;";
          pp.appendChild(link.cloneNode(true));
          header.appendChild(pp);
          headerText += link.innerText.trim() + " ";
        }
      });
    }

    if(meta.publication && headerText.indexOf(meta.publication) < 0){
      var pub = document.createElement("p");
      pub.style.cssText = "font-size:13px;color:#666;margin:0 0 .6em;font-weight:600;";
      if(meta.publicationUrl){
        pub.innerHTML = '<a href="' + meta.publicationUrl + '">' + meta.publication + '</a>';
      } else {
        pub.textContent = meta.publication;
      }
      header.appendChild(pub);
      headerText += meta.publication + " ";
    }

    if(meta.title){
      var h1 = document.createElement("h1");
      h1.textContent = meta.title;
      h1.style.cssText = "margin:0 0 .35em;line-height:1.2;font-size:1.65em;font-weight:700;";
      header.appendChild(h1);
      headerText += meta.title + " ";
    }

    if(blocks){
      blocks.afterTitle.forEach(function(b){
        stripHeaderNoise(b);
        var c = b.cloneNode(true);
        stripHeaderNoise(c);
        var txt = (c.innerText || "").trim();
        if(!txt || isNoiseLink(txt.split("\\n")[0])) return;
        header.appendChild(c);
        headerText += txt + " ";
      });
    }

    if(meta.subtitle && headerText.indexOf(meta.subtitle) < 0){
      var sub = document.createElement("p");
      sub.textContent = meta.subtitle;
      sub.style.cssText = "font-size:1.05em;color:#444;margin:0 0 .85em;line-height:1.45;";
      header.appendChild(sub);
    }

    if(meta.author && headerText.indexOf(meta.author) < 0){
      var authorLine = document.createElement("p");
      authorLine.style.cssText = "font-size:13px;color:#555;margin:0 0 .25em;";
      if(meta.authorUrl){
        authorLine.innerHTML = '<a href="' + meta.authorUrl + '">' + meta.author + '</a>';
      } else {
        authorLine.textContent = meta.author;
      }
      header.appendChild(authorLine);
    }

    if(meta.date && headerText.indexOf(meta.date) < 0){
      var dateLine = document.createElement("p");
      dateLine.textContent = meta.date;
      dateLine.style.cssText = "font-size:13px;color:#555;margin:0;";
      header.appendChild(dateLine);
    }

    return header.childNodes.length ? header : null;
  }

  function extractMeta(){
    var bodyEl = document.querySelector(
      ".body.markup,.available-content,.post-content,[data-testid='post-body']"
    );
    var titleEl = findTitleNearBody(bodyEl);

    var meta = {
      publication: "",
      publicationUrl: "",
      title: titleEl ? titleEl.innerText.trim() : "",
      subtitle: "",
      author: "",
      authorUrl: "",
      date: ""
    };

    var pub = findPublication(titleEl, bodyEl);
    if(pub) {
      meta.publication = pub.publication;
      meta.publicationUrl = pub.publicationUrl;
    }

    if(!meta.title) {
      var ogTitle = metaContent("og:title");
      if(ogTitle) meta.title = ogTitle.split(/\s[-–—|]\s*(by|from|\|)/i)[0].trim();
    }

    if(titleEl) {
      var subNext = titleEl.nextElementSibling;
      if(subNext && subNext.matches("h2,h3,h4,[class*='subtitle'],.subtitle,.deck")) {
        meta.subtitle = subNext.innerText.trim();
      }
    }

    // Walk siblings between title and body (Substack: subtitle row, then byline row)
    if(titleEl && bodyEl) {
      var parent = titleEl.parentElement;
      while(parent && !parent.contains(bodyEl)) parent = parent.parentElement;

      if(parent) {
        var pastTitle = false;
        for(var i = 0; i < parent.children.length; i++){
          var child = parent.children[i];
          if(child === titleEl || child.contains(titleEl)) { pastTitle = true; continue; }
          if(!pastTitle) {
            if(!meta.publication) {
              var earlyLink = child.matches("a") ? child : child.querySelector("a");
              if(earlyLink && (earlyLink.innerText||"").trim() && !isNoiseLink(earlyLink.innerText.trim())) {
                meta.publication = earlyLink.innerText.trim();
                meta.publicationUrl = earlyLink.href || "";
              }
            }
            continue;
          }
          if(child === bodyEl || child.contains(bodyEl)) break;

          if(!meta.subtitle) {
            var subNode = child.querySelector("h2,h3,[class*='subtitle'],.subtitle,.deck") || child;
            var subText = (subNode.innerText || "").trim();
            if(subText && subText.length < 400 && !child.querySelector("time") && !pickAuthorLink(child)) {
              meta.subtitle = subText.split("\\n")[0].trim();
            }
          }
          if(!meta.author) {
            var auth = pickAuthorLink(child);
            if(auth) {
              meta.author = auth.innerText.trim();
              meta.authorUrl = auth.href || "";
            }
          }
          if(!meta.date) meta.date = pickDate(child);
        }
      }

      // Direct next-sibling walk (title and body are often adjacent blocks)
      var sib = titleEl.nextElementSibling;
      while(sib && sib !== bodyEl && !sib.contains(bodyEl)){
        if(!meta.subtitle) {
          var st = (sib.innerText || "").trim();
          if(st && st.length < 400 && !pickAuthorLink(sib) && !sib.querySelector("time")) {
            meta.subtitle = st.split("\\n")[0].trim();
          }
        }
        if(!meta.author) {
          var a = pickAuthorLink(sib);
          if(a) { meta.author = a.innerText.trim(); meta.authorUrl = a.href || ""; }
        }
        if(!meta.date) meta.date = pickDate(sib);
        sib = sib.nextElementSibling;
      }
    }

    if(!meta.subtitle) {
      var subEl = document.querySelector(".subtitle, h3.subtitle, [class*='subtitle'], .post-subtitle, .deck");
      if(subEl) meta.subtitle = subEl.innerText.trim();
    }
    if(!meta.author) {
      var scope = titleEl ? titleEl.parentElement : document;
      if(bodyEl && titleEl) {
        var between = titleEl.nextElementSibling;
        while(between && between !== bodyEl && !between.contains(bodyEl)){
          var auth = pickAuthorLink(between);
          if(auth) { meta.author = auth.innerText.trim(); meta.authorUrl = auth.href || ""; break; }
          between = between.nextElementSibling;
        }
      }
      if(!meta.author) {
        var authEl = pickAuthorLink(scope) || pickAuthorLink(document);
        if(authEl) { meta.author = authEl.innerText.trim(); meta.authorUrl = authEl.href || ""; }
      }
    }
    if(!meta.date) meta.date = pickDate(document);

    enrichMetaFromBlocks(meta, titleEl, bodyEl);
    applyJsonLd(meta);
    applyHeadMeta(meta);

    return meta;
  }

  var meta = extractMeta();
  window.__articlePdfMeta = meta;

  var bodyElKeep = document.querySelector(
    ".body.markup,.available-content,.post-content,[data-testid='post-body']"
  );
  var titleElKeep = findTitleNearBody(bodyElKeep);

  document.querySelectorAll("iframe").forEach(function(iframe){
    var src = iframe.src || iframe.getAttribute("data-src") || "";
    if(!src) { iframe.remove(); return; }
    var url = src.replace("/embed/", "/watch?v=").replace("youtube-nocookie.com", "youtube.com");
    var placeholder = document.createElement("p");
    placeholder.innerHTML = '▶ Video: <a href="' + url + '">' + url + '</a>';
    placeholder.style.cssText = "padding:12px;background:#f3f4f6;border-radius:6px;margin:1em 0;";
    iframe.parentNode.replaceChild(placeholder, iframe);
  });

  var candidates = Array.from(document.querySelectorAll(
    ".body.markup,.available-content,.post-content,.article-content,.entry-content,article,main,[role='main'],.content"
  ));
  if(!candidates.length) candidates = Array.from(document.body.children);
  if(!candidates.length) return;

  var filtered = candidates.filter(function(el){
    return !candidates.some(function(other){ return other !== el && el.contains(other) && score(other) > 500; });
  });
  if(!filtered.length) filtered = candidates;

  var best = filtered.reduce(function(a,b){return score(b)>score(a)?b:a;}, filtered[0]);
  if(!best) return;

  var clone = best.cloneNode(true);

  // Remove title-block duplicates from body — header carries attribution.
  if(meta.title) {
    clone.querySelectorAll("h1").forEach(function(h){
      if(h.innerText.trim() === meta.title) h.remove();
    });
  }
  if(meta.subtitle) {
    clone.querySelectorAll("h2,h3,p").forEach(function(el){
      if(el.innerText.trim() === meta.subtitle) el.remove();
    });
  }

  ["script","style","noscript","nav","header","footer","aside",
   "form","button","input","select","textarea","[aria-hidden='true']",
   "[id*='cookie' i]","[class*='cookie' i]","[id*='consent' i]","[class*='consent' i]",
   "[id*='gdpr' i]","[class*='gdpr' i]","[id*='modal' i]","[class*='modal' i]",
   "[id*='popup' i]","[class*='popup' i]",
   "[class*='subscription' i]","[class*='subscribe' i]","[class*='newsletter' i]",
   "[class*='share' i]","[class*='social' i]","[class*='related' i]",
   "[class*='recommendation' i]","[class*='comment' i]","[class*='footer' i]"
  ].forEach(function(sel){
    clone.querySelectorAll(sel).forEach(function(el){el.remove();});
  });

  var allowed = new Set(["src","srcset","alt","href","colspan","rowspan"]);
  var walker = document.createTreeWalker(clone, NodeFilter.SHOW_ELEMENT);
  while(walker.nextNode()){
    var el = walker.currentNode;
    Array.from(el.attributes).forEach(function(a){
      if(!allowed.has(a.name.toLowerCase())) el.removeAttribute(a.name);
    });
  }
  clone.querySelectorAll("img").forEach(function(img){
    var ds = img.getAttribute("data-src") || img.getAttribute("data-lazy-src") || img.getAttribute("data-original");
    if(ds && (!img.getAttribute("src") || img.getAttribute("src").indexOf("data:") === 0)) img.setAttribute("src", ds);
    if(!img.getAttribute("src") && img.currentSrc) img.setAttribute("src", img.currentSrc);
  });

  document.body.innerHTML = "";
  var container = document.createElement("main");
  Object.assign(container.style,{
    width:"100%",maxWidth:"none",margin:"0",padding:"8px 6px",
    fontSize:"17px",lineHeight:"1.55",
    fontFamily:"system-ui,-apple-system,'Segoe UI',sans-serif",
    color:"#111",background:"#fff"
  });

  var header = buildAttributionHeader(titleElKeep, bodyElKeep, meta);
  if(header) container.appendChild(header);

  container.appendChild(clone);
  document.body.appendChild(container);

  var style = document.createElement("style");
  style.textContent = [
    "*{box-sizing:border-box;color:#111!important;background:transparent!important}",
    "body{margin:0!important;background:#fff!important}",
    "main{background:#fff!important;padding-bottom:0!important}",
    "main,article,section,div{width:auto!important;max-width:none!important}",
    "p,li,blockquote{max-width:none!important}",
    "img,video,svg{max-width:100%!important;height:auto!important;display:block!important}",
    "img{page-break-inside:avoid!important;object-fit:contain!important}",
    "pre,code{white-space:pre-wrap!important;word-break:break-word!important;background:#f5f5f5!important}",
    "p{margin:0 0 .8em}",
    "h1,h2,h3,h4{margin:1em 0 .4em;line-height:1.25}",
    "header a{color:#0f4c81!important;text-decoration:underline!important}",
    "header p{margin:0 0 .35em}",
    "header h2,header h3,header h4{font-size:1.05em;color:#444!important;margin:0 0 .85em;font-weight:normal;line-height:1.45}",
    "header time{font-size:13px;color:#555!important}",
    "a{color:#0f4c81!important;text-decoration:none}",
    "main>*:last-child{margin-bottom:0!important;padding-bottom:0!important}"
  ].join("");
  document.head.appendChild(style);
})();`;
