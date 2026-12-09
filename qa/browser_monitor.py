"""Compatibility entry point for the updated offline model browser test."""
import pathlib,runpy
runpy.run_path(str(pathlib.Path(__file__).with_name('browser_dynamic_model.py')),run_name='__main__')
