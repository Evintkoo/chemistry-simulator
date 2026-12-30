# Developer-only LAMMPS reference harness (D5). Never part of a user image.
# Needs pyproject.toml and uv.lock beside this file: python 3.12, lammps[mpi]==2025.7.22.4.0,
# numpy, pytest and coverage. The wheel links libmpi, which the mpich package puts in /opt/venv/lib.
FROM python:3.12-slim@sha256:df5f432ededef71dda688441d1e57f631b2427541ac6cce5cf65da41745d3f76

ENV REFERENCE_IMAGE_DIGEST=sha256:df5f432ededef71dda688441d1e57f631b2427541ac6cce5cf65da41745d3f76 \
    UV_PROJECT_ENVIRONMENT=/opt/venv \
    LD_LIBRARY_PATH=/opt/venv/lib \
    PATH=/opt/venv/bin:/usr/local/bin:/usr/bin:/bin \
    PYTHONDONTWRITEBYTECODE=1

RUN pip install --no-cache-dir uv==0.13.1
COPY pyproject.toml uv.lock /opt/harness/
RUN cd /opt/harness && uv sync --locked --no-install-project
WORKDIR /repo
