FROM node:26-alpine

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY src ./src

# Owned by the non-root user, for runs without the ./data bind mount.
RUN mkdir /data && chown node:node /data
USER node
ENV DATA_FILE=/data/data.json
ENV REVIEWS_FILE=/data/reviews.json

CMD ["node", "src/index.js"]
