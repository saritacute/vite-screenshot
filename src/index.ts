import getPort from 'get-port';
import { spawn } from 'node:child_process';
import { lstat, unlink } from 'node:fs/promises';
import { resolve } from 'node:path';
import puppeteer from 'puppeteer';
import kill from 'tree-kill';
import type { Plugin } from 'vite';

interface ScreenshotConfig {
	/**
	 * @default 1000
	 */
	width?: number;
	/**
	 * @default 1080
	 */
	height?: number;
	/**
	 * @default 'static/screenshot'
	 */
	filePath?: string;
	/**
	 * @default 'webp'
	 */
	fileType?: 'png' | 'jpeg' | 'webp';
	/**
	 * @default 80
	 */
	quality?: number;
	/**
	 * @default true
	 */
	fullPage?: boolean;
}

export function screenshot(config?: ScreenshotConfig) {
	const type = config?.fileType ?? 'webp';
	const path = resolve(`${config?.filePath ?? 'static/screenshot'}.${type}`);
	const quality = config?.quality ?? 80;
	const fullPage = config?.fullPage ?? true;
	const width = config?.width ?? 1000;
	const height = config?.height ?? 1080;

	const plugin: Plugin = {
		name: 'screenshot',
		apply(cfg, env) {
			return env.command === 'build' && cfg.mode === 'production';
		},
		async writeBundle() {
			try {
				/*
				 * As per https://github.com/sveltejs/kit/issues/8795, hooks run twice in svelte.
				 * We need to check if file already exists so we don't run the screenshot twice
				 */
				await lstat(path);
				return;
			} catch {
				this.info('Obtaining screenshot..');
			}

			const port = await getPort({ port: [8080, 4200, 3000, 5173] });
			const developmentEnvironment = await runDevelopmentEnvironment({ port });

			if (!developmentEnvironment.ok) {
				developmentEnvironment.end();
				return this.error('Failed to obtain screenshot.');
			}

			try {
				const browser = await puppeteer.launch({
					headless: true,
					args: ['--no-sandbox', '--disable-setuid-sandbox'],
				});

				const page = await browser.newPage();

				await page.setViewport({
					width,
					height,
				});

				await page.goto(`http://localhost:${port}/`);

				await page.screenshot({
					type,
					path,
					quality,
					fullPage,
				});

				await browser.close();

				this.info('Screenshot obtained.');
			} catch {
				this.error('Failed to obtain screenshot.');
			} finally {
				developmentEnvironment.end();
			}
		},
		async closeBundle() {
			try {
				await unlink(path);
			} catch {}
		},
		enforce: 'pre',
	};

	return plugin;
}

function runDevelopmentEnvironment({ port }: { port: number }) {
	return new Promise<{
		ok: boolean;
		end: () => void;
	}>((resolve) => {
		const child = spawn('pnpm', ['dev', `--port=${port}`], {
			shell: true,
		});

		child.stdout.on('data', (data) => {
			if (data.toString().includes(port)) {
				resolve({
					ok: true,
					end() {
						if (child.pid) {
							kill(child.pid);
						}
					},
				});
			}
		});

		child.stdout.on('error', () => {
			resolve({
				ok: false,
				end() {
					if (child.pid) {
						kill(child.pid);
					}
				},
			});
		});
	});
}

export default screenshot;
