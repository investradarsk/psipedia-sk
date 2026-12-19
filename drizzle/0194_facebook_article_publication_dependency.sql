-- Keep article-linked Facebook posts distinguishable even after ON DELETE SET NULL.
ALTER TABLE facebook_image_posts ADD COLUMN article_publication_required INTEGER NOT NULL DEFAULT 0
  CHECK(article_publication_required IN (0,1));

UPDATE facebook_image_posts SET article_publication_required=1 WHERE article_id IS NOT NULL;

CREATE TRIGGER facebook_image_article_dependency_insert
AFTER INSERT ON facebook_image_posts
WHEN NEW.article_id IS NOT NULL AND NEW.article_publication_required=0
BEGIN
  UPDATE facebook_image_posts SET article_publication_required=1 WHERE id=NEW.id;
END;

CREATE TRIGGER facebook_image_article_dependency_update
AFTER UPDATE OF article_id ON facebook_image_posts
WHEN NEW.article_id IS NOT NULL AND NEW.article_publication_required=0
BEGIN
  UPDATE facebook_image_posts SET article_publication_required=1 WHERE id=NEW.id;
END;
