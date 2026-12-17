FROM alpine:3.22
RUN apk add --no-cache python3 tzdata
ENV TZ=Europe/Amsterdam PYTHONUNBUFFERED=1
WORKDIR /app
COPY server.py wp_statistics.py spotify_account.py room_migrations.json /app/
COPY web /app/web
CMD ["python3", "/app/server.py"]
