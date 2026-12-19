/**
 * Paul, 19 Dec (photo formats, option A): what the crop screen shows is what is cut. The cropper is given the phone's
 * still working copy (a JPEG made by pickPhoto: for a GIF, the decoder's single frame) and shows only that file, in the
 * frame and in the preview; Use photo cuts that same file (photoCrop.test: crop(picked, rect); photoFormats.test).
 */
import { fireEvent, render, screen } from "@testing-library/react-native";
import { PhotoCropper } from "../components/PhotoCropper";

it("the frame and the preview show the working copy itself, nothing else; Use photo answers a rect of it", async () => {
  const photo = { uri: "file:///cache/work.jpg", width: 1600, height: 1200, temp: ["file:///cache/e.gif", "file:///cache/work.jpg"] };
  const onUse = jest.fn();
  await render(<PhotoCropper photo={photo} onUse={onUse} onAnother={jest.fn()} onCancel={jest.fn()} />);
  const sources: string[] = [];
  const walk = (n: unknown): void => {
    if (!n || typeof n !== "object") return;
    if (Array.isArray(n)) { n.forEach(walk); return; }
    const node = n as { props?: { source?: unknown }; children?: unknown };
    const src = node.props?.source;
    const list = Array.isArray(src) ? src : src ? [src] : [];
    for (const x of list) if (x && typeof x === "object" && "uri" in x) sources.push((x as { uri: string }).uri);
    walk(node.children);
  };
  walk(screen.toJSON());
  expect(sources.length).toBeGreaterThanOrEqual(2);
  expect(new Set(sources)).toEqual(new Set(["file:///cache/work.jpg"]));   // never the picked GIF
  await fireEvent.press(screen.getByTestId("photo-crop-use"));
  expect(onUse).toHaveBeenCalledWith(expect.objectContaining({ width: 1200, height: 1200 }));
});
