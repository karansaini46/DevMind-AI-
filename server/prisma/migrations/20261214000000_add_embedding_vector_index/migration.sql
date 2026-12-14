CREATE INDEX IF NOT EXISTS "Embedding_embedding_cosine_idx"
ON "Embedding"
USING hnsw ("embedding" vector_cosine_ops);
