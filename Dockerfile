FROM python:3.11-slim

WORKDIR /app
COPY twiggy_genie ./twiggy_genie
COPY static ./static
COPY dataset ./dataset
COPY scripts ./scripts

ENV HOST=0.0.0.0
ENV PORT=8080
ENV TWIGGY_DB_PATH=/app/data/twiggy_genie.db

RUN mkdir -p /app/data
EXPOSE 8080

CMD ["python3", "-m", "twiggy_genie.server"]
