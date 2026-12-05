FROM node:24-bookworm-slim
WORKDIR /app/web
COPY web/package*.json ./
RUN npm ci
COPY design/tokens.css /app/design/tokens.css
COPY web/ ./
ENV API_ORIGIN=http://api:8080
RUN npm run build
USER node
CMD ["npm","start"]
