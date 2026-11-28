# Imagem de desenvolvimento do web (Vite). Sem segredos: VITE_API_URL vem do docker-compose / .env.
FROM node:22-alpine

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY . .

EXPOSE 5173
CMD ["npm", "run", "dev", "--", "--host", "0.0.0.0", "--port", "5173"]
