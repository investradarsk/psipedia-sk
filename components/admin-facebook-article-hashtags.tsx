"use client";

import { useState } from "react";
import { AdminActionButton } from "@/components/admin-interaction-system";
import { appendFacebookArticleHashtags, suggestFacebookArticleHashtags, type FacebookHashtagArticle } from "@/lib/facebook-article-hashtags";

export function AdminFacebookArticleHashtags({ article, caption, onInsert }: {
  article: FacebookHashtagArticle;
  caption: string;
  onInsert: (selected: string[]) => void;
}) {
  const [tags, setTags] = useState<string[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const chosen = tags.filter(tag => selected.includes(tag));
  const canInsert = appendFacebookArticleHashtags(caption, chosen) !== caption;
  return <div>
    <AdminActionButton type="button" variant="secondary" onClick={() => {
      const proposed = suggestFacebookArticleHashtags(article);
      setTags(proposed);
      setSelected(proposed);
    }}>Navrhnúť hashtagy</AdminActionButton>
    {tags.length > 0 && <fieldset aria-label="Navrhnuté hashtagy" style={{margin: "8px 0", display: "flex", gap: 8, flexWrap: "wrap"}}>
      {tags.map(tag => <label key={tag} className="admin-check">
        <input type="checkbox" checked={selected.includes(tag)} onChange={event => {
          const checked = event.target.checked;
          setSelected(current => checked ? [...current, tag] : current.filter(value => value !== tag));
        }}/> {tag}
      </label>)}
      <AdminActionButton type="button" variant="secondary" disabled={!canInsert}
        onClick={() => onInsert(chosen)}>Pridať vybrané do popisu</AdminActionButton>
    </fieldset>}
  </div>;
}
