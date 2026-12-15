// One place for the names that may still change.
export const NAME = 'vkurko/files';
export const IMAGE = 'vkurko/files';
export const REPO = 'https://github.com/vkurko/files';
export const SPONSOR = 'https://github.com/sponsors/vkurko?metadata_project=files';

/**
 * Replaces {{NAME}}, {{IMAGE}}, {{REPO}} and {{SPONSOR}} in Markdown text and code blocks. In running
 * text, the product name is styled as a name (see .product-name in site.css).
 */
/** "vkurko/" muted, "files" bold, as in a repository header. */
export const NAME_PARTS = { owner: NAME.slice(0, NAME.lastIndexOf('/') + 1), name: NAME.slice(NAME.lastIndexOf('/') + 1) };

const span = (className, children) => ({ type: 'emphasis', data: { hName: 'span', hProperties: { className: [className] } }, children });
const nameNode = () => span('product-name', [span('product-owner', [{ type: 'text', value: NAME_PARTS.owner }]), { type: 'text', value: NAME_PARTS.name }]);

export function remarkSiteNames() {
    const values = { NAME, IMAGE, REPO, SPONSOR };
    const swap = s => s.replace(/\{\{(NAME|IMAGE|REPO|SPONSOR)\}\}/g, (_, k) => values[k]);
    const splitName = node => {
        if (node.type !== 'text' || !node.value.includes('{{NAME}}')) return [node];
        return node.value.split('{{NAME}}').flatMap((part, i) => [
            ...(i ? [nameNode()] : []),
            ...(part ? [{ type: 'text', value: part }] : []),
        ]);
    };
    const walk = node => {
        if (node.children) node.children = node.children.flatMap(splitName);
        if (typeof node.value === 'string') node.value = swap(node.value);
        if (typeof node.url === 'string') node.url = swap(node.url);
        node.children?.forEach(walk);
    };
    return tree => walk(tree);
}
