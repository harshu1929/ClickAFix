# Deployment Guide

## Hosting

The frontend is hosted on Vercel and deployed from the `main` branch of the GitHub repository.

**Live URL:** https://click-a-fix-three.vercel.app

## How it was set up

1. Logged in to Vercel with GitHub.
2. Imported the ClickAFix repository.
3. Vercel settings used:
   - Framework: Vite
   - Install command: `npm install`
   - Build command: `npm run build`
   - Output directory: `dist`

## Redeploying

Vercel redeploys automatically whenever changes are merged into `main`.
To check a build yourself, run `npm run build` locally. If it passes, the deployment should pass too.

## Environment variables

None for the frontend yet. When Supabase and Gemini keys are added, store them in Vercel's
**Project Settings → Environment Variables**, never in GitHub.
