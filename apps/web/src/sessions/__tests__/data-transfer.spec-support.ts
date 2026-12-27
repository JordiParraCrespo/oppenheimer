/** jsdom has no `DataTransfer`; this is a whole one, holding what a gesture carried. */

class FileListOf extends Array<File> implements FileList {
  item(index: number): File | null {
    return this[index] ?? null;
  }
}

class ItemListOf extends Array<DataTransferItem> implements DataTransferItemList {
  add(): DataTransferItem | null {
    throw new Error('DataTransferItemList.add: a gesture’s items are read, not written');
  }
  clear(): void {
    throw new Error('DataTransferItemList.clear: a gesture’s items are read, not written');
  }
  remove(): void {
    throw new Error('DataTransferItemList.remove: a gesture’s items are read, not written');
  }
}

interface TransferredItem {
  kind: string;
  type: string;
  file?: File;
}

export function dataTransfer({
  items = [],
  files = [],
  text = '',
}: {
  items?: TransferredItem[];
  files?: File[];
  text?: string;
}): DataTransfer {
  const fileList = new FileListOf();
  fileList.push(...files);
  const itemList = new ItemListOf();
  itemList.push(
    ...items.map((item) => ({
      kind: item.kind,
      type: item.type,
      getAsFile: () => item.file ?? null,
      getAsString: (callback: FunctionStringCallback | null) => callback?.(text),
      webkitGetAsEntry: () => null,
    })),
  );
  return {
    dropEffect: 'none',
    effectAllowed: 'all',
    files: fileList,
    items: itemList,
    types: files.length > 0 ? ['Files'] : ['text/plain'],
    getData: () => text,
    setData: () => {
      throw new Error('DataTransfer.setData: a gesture’s data is read, not written');
    },
    clearData: () => {
      throw new Error('DataTransfer.clearData: a gesture’s data is read, not written');
    },
    setDragImage: () => {
      throw new Error('DataTransfer.setDragImage: nothing is dragged from here');
    },
  };
}
