FROM node:24-bookworm-slim@sha256:f3690d9da7fcdea20facb2f14f08cbd0f6e442164d8b4bae44f11e850597b48f
WORKDIR /app/web
COPY web/package*.json ./
RUN npm ci
COPY design/tokens.css /app/design/tokens.css
COPY web/ ./
ENV API_ORIGIN=http://api:8080
RUN npm run build
USER node
CMD ["npm","start"]
