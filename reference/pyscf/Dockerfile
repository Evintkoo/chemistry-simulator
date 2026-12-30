# Developer-only PySCF reference harness (D5). Never part of a user image.
# Needs pyproject.toml and uv.lock beside this file: python 3.13, pyscf==2.15.1, numpy,
# mpmath, pytest and coverage.
#
#   docker build --platform linux/amd64 -t bstudio-pyscf-ref reference/pyscf
#   docker run --rm --platform linux/amd64 -v "$PWD:/repo" bstudio-pyscf-ref \
#       python reference/pyscf/boys.py
#   (the same with reference/pyscf/run.py writes fixtures/reference/quantum/pyscf)
FROM python:3.13-slim@sha256:8ecf205d1da0963036b80808e1d91b2a92c6eb305ecf9e663b5b4934e33d0f1f

ENV UV_PROJECT_ENVIRONMENT=/opt/venv \
    PATH=/opt/venv/bin:/usr/local/bin:/usr/bin:/bin \
    PYTHONDONTWRITEBYTECODE=1 \
    OMP_NUM_THREADS=1

RUN pip install --no-cache-dir uv==0.13.1
COPY pyproject.toml uv.lock /opt/harness/
RUN cd /opt/harness && uv sync --locked --no-install-project
WORKDIR /repo
