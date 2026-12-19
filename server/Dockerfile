FROM oven/bun:1.4.4-alpine
WORKDIR /app
# The lockfile by its name, and an install that takes it to the letter: every build of one commit holds the same packages,
# on this host or a new one, and a build without the lockfile, or with one package.json has moved on from, stops here.
# To change a dependency: edit package.json, run `bun install --lockfile-only` in server/, and commit both.
COPY package.json bun.lock ./
RUN bun install --production --frozen-lockfile
COPY src ./src
EXPOSE 8787
CMD ["bun", "run", "src/index.js"]
