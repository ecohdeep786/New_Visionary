FROM clamav/clamav:1.5.5-debian13-slim@sha256:d1d22e1cf0be19f3b0d58347dded3c28122e0331dcdca65d5829f64d25eb35fb
USER root
RUN apt-get update && apt-get install -y --no-install-recommends python3 poppler-utils libseccomp2 && rm -rf /var/lib/apt/lists/*
WORKDIR /opt/inspection
COPY inspection.py parse.py clamd.conf freshclam.conf ./
ENV TZ=UTC LANG=C PYTHONDONTWRITEBYTECODE=1
USER clamav
RUN freshclam --config-file=/opt/inspection/freshclam.conf --stdout
ENTRYPOINT ["python3", "-I", "/opt/inspection/inspection.py"]
CMD []
