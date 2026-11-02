FROM node:26-alpine

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY src ./src

# The named volume inherits this ownership, so the non-root user can write to it.
RUN mkdir /data && chown node:node /data
USER node
ENV DATA_FILE=/data/data.json

CMD ["node", "src/index.js"]
