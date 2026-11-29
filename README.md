![LUNGXAI LOGO](https://github.com/user-attachments/assets/31a38582-d823-4d31-a14e-3df083df65ea)

# AI-Supported Lung Nodule Detection and Classification Using Medical Imaging

---

## Team Members

| Name | Student ID |
|------|------------|
| Jahnavi Sharma | 1024030597 |
| Sehajdeep Sonie | 1024030598 |

---

## Abstract

This project presents an AI-supported medical imaging system for detecting and classifying pulmonary nodules in chest CT scans. The system integrates a two-stage deep learning pipeline with Explainable AI (XAI) techniques to provide clinically interpretable results alongside automated detections.

The pipeline combines a 3D nodule-centre detector (Stage 1) with a 2.5D concept-bottleneck multi-task characteriser (Stage 2). The integrated pipeline provides detection confidence, malignancy-related predictions, eight radiological concepts, and a per-nodule segmentation mask. The concept-bottleneck approach makes the malignancy prediction interpretable through radiological features.

The project focuses on integrating pretrained research models into a complete application workflow, including frontend development, backend API integration, AI inference services, CT scan processing, results visualization, and deployment.

---

## Repository Structure

```text
pulmo-app/
├── ai/                          # AI models & ML components
│   ├── Pulmo/                   # Two-stage pipeline (Git submodule)
│   └── models/                  # Model checkpoints
│       ├── segresnet_25d_best_.pt
│       ├── segresnet_25d_adam.pt
│       └── ogrenci_model_25D_full.pt
├── backend/                     # Node.js API + Python AI service
│   ├── ai_service/              # FastAPI inference service (Pulmo)
│   ├── ai_analysis.py           # SegResNet analysis pipeline
│   └── run_analysis.py          # Analysis entry point
├── UI/                          # React frontend (Vite)
├── docs/                        # Project documentation
│   ├── reports/                 # University reports (PDF/Word)
│   ├── AUDIT_FINAL_REPORT.md
│   ├── PIPELINE_IMPROVEMENTS_SUMMARY.md
│   ├── PIPELINE_REVIEW.md
│   ├── UI_Setup.md
│   └── NLP_TRAINING.md
├── research/                    # Research scripts, notebooks, experiments
│   ├── notebooks/               # Research notebooks and experiments
│   ├── scripts/                 # Audit and analysis scripts
│   ├── figures/                 # Alignment audit visualisations
│   ├── data/                    # CT segment mappings
│   └── gradcam/                 # GradCAM experiments
├── patches/                     # Git patches
├── README.md
├── MODEL.md                     # Model ownership & development policy
└── start.bat                    # Application startup
```

---

## Project Implementation

The project integrates existing pretrained AI models with a web-based application to provide an end-to-end workflow for pulmonary nodule analysis.

The implementation includes:

- React-based frontend for user interaction and CT study management.
- Node.js and Express backend for API handling.
- Python FastAPI service for AI inference.
- Integration of pretrained deep learning models.
- CT scan processing and AI-based nodule analysis.
- Visualization of detected candidates and segmentation results.
- Display of model-generated predictions and radiological concepts.
- Application setup and deployment configuration.

**Our contribution:** The project work focuses on application development, integration of the existing AI pipeline, backend and frontend implementation, inference workflow, visualization, testing, and deployment.

---

## AI Module (Pulmo)

The **Pulmo** submodule contains the deep learning pipeline, developed and versioned independently.

| Resource | Link |
|----------|------|
| GitHub Repository | [ariyulistanbul/Pulmo](https://github.com/ariyulistanbul/Pulmo) |
| HuggingFace Model | [ariyul/Pulmo](https://huggingface.co/ariyul/Pulmo) |
| Location in repo | `ai/Pulmo` (Git submodule) |

### Pipeline

| Stage | Model | Task |
|-------|-------|------|
| Stage 1 | HeatmapUNet3D | Detect nodule centres using a 3D sliding-window heatmap over the CT scan |
| Stage 2 | Student2p5D | Detection, malignancy prediction, eight radiological concepts, and segmentation mask |

### Performance (Internal Test — LUNA16)

The following metrics are reported by the upstream Pulmo project and are included as reference performance figures. They should not be interpreted as independently reproduced results from this application.

| Task | Metric | Score |
|------|--------|-------|
| Stage 2 Detection | AUC | 0.9981 |
| Stage 2 Malignancy | AUC | 0.9862 |
| Stage 2 Segmentation | Dice | 0.8573 |
| Stage 1 CPM | Mean Sensitivity | 0.629 |
| Stage 1 Sensitivity @ 16 FP/scan | Sensitivity | 0.956 |

---





## Quick Start

### Clone

This repository uses a **Git submodule** (`ai/Pulmo`). A plain `git clone` will leave the submodule folder empty. Use one of the methods below.

#### Option A — Clone everything at once (recommended)

```bash
git clone --recurse-submodules https://github.com/jahnavisharma14092005/lungnodule-ml-project.git
```

#### Option B — Already cloned without `--recurse-submodules`?

```bash
git submodule update --init --recursive
```

This fetches the Pulmo submodule from:

```text
https://github.com/ariyulistanbul/Pulmo.git
```

#### Pulling Updates

When the main repository has new commits:

```bash
git pull
git submodule update --recursive
```

Or in one command:

```bash
git pull && git submodule update --recursive
```

> **Note:** If someone updates the Pulmo submodule pointer, `git submodule update --recursive` checks out the referenced commit. Do not independently replace or modify upstream model files without documenting the changes. Model development and upstream changes should follow the original Pulmo repository's ownership and contribution guidelines.

### First Time — Run Setup

```bash
setup.bat
```

`setup.bat` is intended to:

- Check whether Node.js and Python are installed.
- Run `npm install` for backend and UI.
- Install Python packages from the relevant requirements files.
- Create `backend/.env` from `.env.example` if missing.
- Configure the database connection.
- Launch the application through `start.bat`.

If any step fails, check the displayed error and follow the manual setup instructions.

### Subsequent Runs

```bash
start.bat
```

### Local Service URLs

| Service | URL |
|---------|-----|
| Backend API | http://localhost:3001 |
| AI Service (Pulmo) | http://localhost:3002 |
| Frontend | http://localhost:5173 |

### First Run: Download Pulmo Model

Once the application is running, navigate to the New Study page and click **Download Pulmo** in the AI Analysis section, if the model download option is available.

```text
http://localhost:5173/new-study
```

---

## Installation Options

There are two ways to install and run the project after cloning.

### Option 1 — Automatic (recommended)

```bash
setup.bat
```

This setup script is intended to check prerequisites, install dependencies, configure the environment, and launch the application. If any step fails, follow the displayed instructions for manual resolution.

### Option 2 — Manual

Follow the step-by-step instructions in **[docs/UI_Setup.md](docs/UI_Setup.md)**:

- Install Node.js and Python dependencies.
- Configure `backend/.env`.
- Configure the required database.
- Install the AI service dependencies.
- Verify that the required model checkpoints are available.

Once setup is complete, launch the application with:

```bash
start.bat
```

---

## Live Demo

The application can be accessed through the currently configured Cloudflare Quick Tunnel when the local application services and tunnel are running.

**Note:** The Quick Tunnel URL is temporary and may change after restarting the tunnel. Use the latest active URL generated by the deployment script.

---

## Disclaimer

**This project is for academic and research purposes only. It is not intended for clinical diagnosis or medical use.**

The AI-generated outputs are experimental and must not be used as a substitute for professional medical advice, diagnosis, or treatment.
