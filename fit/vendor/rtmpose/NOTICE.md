# RTMPose-m (ręka, noga i but)

`rtmpose-m-384.onnx` — model pozy RTMPose-m z projektu [MMPose](https://github.com/open-mmlab/mmpose) (OpenMMLab), licencja Apache-2.0 (plik LICENSE).

- Źródło: `rtmpose-m_simcc-body7_pt-body7-halpe26_700e-384x288-89e6428b_20230605` (download.openmmlab.com, wersja ONNX).
- Zmiana wobec oryginału: wagi zapisane w 8 bitach (plik 14 MB zamiast 55 MB), sieć bez zmian. Różnica wobec oryginału na zdjęciach testowych: do 5 mm.
- Strona bierze z niego łokieć, nadgarstek, kolano, kostkę, piętę i duży palec bliższej strony ciała (`fit/js/limbs.js`); biodro — razem z MediaPipe, tylko jako podpowiedź.
- Uruchamia go `fit/js/worker.js` przez onnxruntime-web (`fit/vendor/ort`, licencja MIT). Zdjęcia nie opuszczają przeglądarki.
