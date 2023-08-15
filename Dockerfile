# syntax=docker/dockerfile:1

FROM node:20-alpine AS build
WORKDIR /app
COPY ./package.json ./package.json
RUN apk add --no-cache build-base vips-dev vips-tools vips-heif
RUN npm install --omit=dev

FROM node:20-alpine
WORKDIR /app
COPY ./package.json ./package.json
COPY ./build ./build
COPY --from=build /app/node_modules ./node_modules
RUN apk add --no-cache vips-dev vips-tools vips-heif ffmpeg
CMD node build
EXPOSE 3000