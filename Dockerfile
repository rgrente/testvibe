# Image de production pour apps/web (Next.js), à partir du monorepo pnpm complet.
#
# L'image conserve l'arbre du monorepo et les node_modules de packages/db :
# @testvibe/db est externalisé par Next, donc @libsql/client et ses dépendances
# doivent être résolus par Node au runtime. Elle démarre avec `next start`
# plutôt qu'en mode standalone.

FROM node:24.19.0-alpine AS base
RUN corepack enable
WORKDIR /app

# --- deps : installe toutes les dépendances (mise en cache par layer Docker) ---
FROM base AS deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/web/package.json apps/web/package.json
COPY packages/core/package.json packages/core/package.json
COPY packages/db/package.json packages/db/package.json
RUN pnpm install --frozen-lockfile

# --- builder : build packages/db, packages/core puis apps/web (ordre topologique pnpm) ---
FROM base AS builder
COPY --from=deps /app/node_modules ./node_modules
COPY --from=deps /app/apps/web/node_modules ./apps/web/node_modules
COPY --from=deps /app/packages/core/node_modules ./packages/core/node_modules
COPY --from=deps /app/packages/db/node_modules ./packages/db/node_modules
COPY . .
RUN pnpm build

# --- runner : image finale, démarre le serveur Next.js ---
FROM base AS runner
ENV NODE_ENV=production
COPY --from=builder --chown=node:node /app ./
RUN mkdir -p /app/apps/web/uploads /app/apps/web/backups /app/apps/web/.next/cache \
  && chown -R node:node /app/apps/web/uploads /app/apps/web/backups /app/apps/web/.next/cache

USER node
EXPOSE 3000
WORKDIR /app/apps/web

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:3000/').then((r)=>{if(!r.ok)process.exit(1)}).catch(()=>process.exit(1))"]

# DATABASE_URL doit être fourni au runtime (ex. chemin vers un volume monté)
# pour persister les données au-delà du cycle de vie du conteneur ; sans ça,
# @testvibe/db retombe sur file:./local.db, relatif à apps/web et éphémère.
#
# Appelle le binaire next directement (plutôt que `pnpm --filter ... start --`) :
# pnpm ne transmettait pas -p/-H proprement à `next start`, qui traitait alors
# le "--" comme la fin des options et "-p" comme argument positionnel.
CMD ["node_modules/.bin/next", "start", "-p", "3000", "-H", "0.0.0.0"]
